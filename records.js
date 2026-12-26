/* =========================================================
   records.js — บันทึกรายการ, ฟิลเตอร์, หมวดหมู่, งบประมาณ, AI และเริ่มแอป
   ========================================================= */

window.onload = async () => {
    try {
        await loadAllData();
        normalizeData();
        setInitialDateTime();
        setRecordType('expense');
        updateMonthDropdowns();
        updateFilterCategoryDropdown();
        updateAutocompleteDatalist();
        updateUI();
        await updateStorageMeter();
    } catch (err) {
        console.error("Initialization error:", err);
    }
};

async function saveGeminiKey() {
    try {
        const key = document.getElementById('geminiApiKey').value.trim();
        await dbSetSetting('geminiApiKey', key);
        localStorage.setItem('geminiApiKey', key);
        await updateStorageMeter();
        alert('บันทึก API Key เรียบร้อยแล้ว!');
    } catch(e) { alert('ไม่สามารถบันทึกได้: ' + e.message); }
}

async function autoClassifyWithAI(isManual = false) {
    try {
        let apiKey = await dbGetSetting('geminiApiKey');
        if (!apiKey) apiKey = localStorage.getItem('geminiApiKey');

        const nameInput = document.getElementById('expenseName').value.trim();
        const catSelect = document.getElementById('expenseCategory');

        if (!nameInput) return;
        if (!apiKey) {
            if (isManual) alert('กรุณาระบุ Gemini API Key ในหน้าตั้งค่าก่อนใช้งานครับ');
            return;
        }

        const allowedCategories = categories[currentRecordType];

        const historyMap = new Map();
        expenses
            .filter(e => e.type === currentRecordType && e.name && e.category)
            .reverse()
            .forEach(e => {
                if (!historyMap.has(e.name.trim().toLowerCase())) {
                    historyMap.set(e.name.trim().toLowerCase(), e.name + " => " + e.category);
                }
            });

        const historyExamples = Array.from(historyMap.values()).slice(0, 30).join("\n");

        const promptText = `คุณคือระบบจัดหมวดหมู่รายการเงินรายรับ-รายจ่ายอัจฉริยะ\n\nหมวดหมู่ที่อนุญาตให้เลือกใช้ (` + currentRecordType + `):\n[` + allowedCategories.join(', ') + `]\n\nตัวอย่างการจัดหมวดหมู่จากประวัติเก่าของผู้ใช้:\n` + historyExamples + `\n\nโจทย์: จงระบุหมวดหมู่ที่เหมาะสมที่สุดสำหรับรายการชื่อ: "` + nameInput + `"\nเงื่อนไข:\n- ต้องเลือกคำตอบที่ตรงกับชื่อหมวดหมู่ที่อยู่ในลิสต์หมวดหมู่ที่อนุญาตเท่านั้น\n- ตอบเฉพาะชื่อหมวดหมู่ตรงๆ ห้ามมีเครื่องหมายอัญประกาศ คำอธิบาย หรือข้อความอื่นเสริมเด็ดขาด`;

        catSelect.style.opacity = "0.5";

        const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [{
                    parts: [{ text: promptText }]
                }],
                generationConfig: {
                    temperature: 0.1
                }
            })
        });

        const data = await response.json();
        
        if (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts[0].text) {
            const predictedCategory = data.candidates[0].content.parts[0].text.trim();
            const matchedCategory = allowedCategories.find(cat => cat.trim() === predictedCategory);
            if (matchedCategory) {
                catSelect.value = matchedCategory;
            }
        }
    } catch (error) {
        console.error('Gemini Classification Error:', error);
    } finally {
        const catSelect = document.getElementById('expenseCategory');
        if (catSelect) catSelect.style.opacity = "1";
    }
}

function setInitialDateTime() {
    const now = new Date();
    now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
    const dateInput = document.getElementById('expenseDate');
    if (dateInput) dateInput.value = now.toISOString().slice(0, 16);
}

function resetForm() {
    document.getElementById('editItemId').value = '';
    document.getElementById('expenseName').value = '';
    document.getElementById('expenseAmount').value = '';
    setInitialDateTime();
    setRecordType('expense');
    
    const btnSave = document.getElementById('btnSaveRecord');
    if (btnSave) {
        btnSave.textContent = 'บันทึกรายการ';
        btnSave.className = 'btn btn-success';
    }
}

function setRecordType(type) {
    currentRecordType = type;
    document.querySelectorAll('.type-btn[data-type]').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-type') === type);
    });
    
    const catSelect = document.getElementById('expenseCategory');
    if (catSelect && categories[type]) {
        catSelect.innerHTML = categories[type].map(cat => `<option value="${cat}">${cat}</option>`).join('');
    }
}

function setFilterType(type, el) {
    currentFilterType = type;
    document.querySelectorAll('.sub-tab').forEach(tab => tab.classList.remove('active'));
    if (el) el.classList.add('active');
    else {
        const defaultTab = document.querySelector(`.sub-tab[data-type="${type}"]`);
        if (defaultTab) defaultTab.classList.add('active');
    }
    
    const totalLabel = document.getElementById('totalLabel');
    if (totalLabel) {
        if (type === 'income') totalLabel.textContent = 'รายรับรวมตามตัวกรอง';
        else if (type === 'expense') totalLabel.textContent = 'รายจ่ายรวมตามตัวกรอง';
        else totalLabel.textContent = 'ยอดคงเหลือตามตัวกรอง';
    }

    currentPage = 1;
    updateUI();
}

function toggleForm(open = null) {
    const form = document.getElementById('formExpense');
    const fab = document.querySelector('.fab');
    if (!form) return;
    
    if (open === true) form.classList.add('open');
    else if (open === false) form.classList.remove('open');
    else form.classList.toggle('open');

    if(form.classList.contains('open')) {
        fab.innerHTML = "✕";
        fab.style.background = "#ef4444";
        window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
        fab.innerHTML = "+";
        fab.style.background = "linear-gradient(135deg, var(--primary), var(--primary-hover))";
        resetForm();
    }
}

async function switchTab(tabId, el) {
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
    const targetTab = document.getElementById('tab-' + tabId);
    if (targetTab) targetTab.classList.add('active');
    if (el) el.classList.add('active');
    
    updateMonthDropdowns();
    if (tabId === 'dashboard') renderDashboard();
    if (tabId === 'calendar') renderCalendar();
    if (tabId === 'settings') {
        renderCategoryManager();
        await updateStorageMeter();
    }
}

function updateAutocompleteDatalist() {
    const datalist = document.getElementById('recentNamesList');
    if (!datalist) return;
    const uniqueNames = [...new Set(expenses.map(item => item.name))];
    datalist.innerHTML = uniqueNames.map(name => `<option value="${escapeHTML(name)}">`).join('');
}

function updateFilterCategoryDropdown() {
    const filterCat = document.getElementById('filterCategory');
    if (!filterCat) return;
    let html = '<option value="">ทุกหมวดหมู่</option>';
    const allCats = [...(categories.income || []), ...(categories.expense || [])];
    allCats.forEach(cat => {
        html += `<option value="${cat}">${cat}</option>`;
    });
    filterCat.innerHTML = html;
}

async function addNewCategory() {
    const type = document.getElementById('newCatType').value;
    const name = document.getElementById('newCatName').value.trim();
    
    if (!name) return alert('กรุณาระบุชื่อหมวดหมู่ด้วยครับ');
    if (categories[type].includes(name)) return alert('มีหมวดหมู่นี้อยู่แล้ว');

    categories[type].push(name);
    try {
        await dbSetSetting('categories', categories);
        localStorage.setItem('myCustomCategories', JSON.stringify(categories));
    } catch(e) {}
    document.getElementById('newCatName').value = '';
    
    setRecordType(currentRecordType);
    updateFilterCategoryDropdown();
    renderCategoryManager();
    await updateStorageMeter();
    alert('เพิ่มหมวดหมู่สำเร็จ!');
}

async function removeCategory(type, catName) {
    if (confirm(`คุณต้องการลบหมวดหมู่ "${catName}" ใช่หรือไม่?`)) {
        categories[type] = categories[type].filter(c => c !== catName);
        try {
            await dbSetSetting('categories', categories);
            localStorage.setItem('myCustomCategories', JSON.stringify(categories));
        } catch(e) {}
        setRecordType(currentRecordType);
        updateFilterCategoryDropdown();
        renderCategoryManager();
        await updateStorageMeter();
    }
}

function renderCategoryManager() {
    const container = document.getElementById('customCategoryList');
    if (!container) return;
    let html = '';

    ['expense', 'income'].forEach(type => {
        html += `<h5 style="margin: 12px 0 6px 0; font-size:13px; color:var(--text-sub);">${type === 'expense' ? '💸 หมวดหมู่รายจ่าย' : '💰 หมวดหมู่รายรับ'}</h5>`;
        (categories[type] || []).forEach(cat => {
            const isDefault = defaultCategories[type] ? defaultCategories[type].includes(cat) : false;
            html += `
            <div class="category-manager-item">
                <span>${cat} ${isDefault ? '<small style="color:#94a3b8;">(เริ่มต้น)</small>' : ''}</span>
                ${!isDefault ? `<button class="btn-delete" onclick="removeCategory('${type}', '${cat}')">ลบ</button>` : ''}
            </div>`;
        });
    });
    container.innerHTML = html;
}

async function setMonthlyBudget() {
    const month = document.getElementById('monthSelector').value;
    if (!month) return alert('กรุณาเลือกเดือนก่อนครับ');

    const currentBudget = budgets[month] || 0;
    const input = prompt(`ตั้งงบประมาณรายจ่ายสำหรับเดือน ${month}:`, currentBudget);
    if (input !== null) {
        const val = parseFloat(input);
        if (!isNaN(val) && val >= 0) {
            budgets[month] = val;
            try {
                await dbSetSetting('budgets', budgets);
                localStorage.setItem('myBudgetsData', JSON.stringify(budgets));
            } catch(e) {}
            renderDashboard();
            await updateStorageMeter();
        } else {
            alert('กรุณากรอกตัวเลขจำนวนเงินให้ถูกต้อง');
        }
    }
}

function clearFilters() {
    document.getElementById('searchInput').value = '';
    
    const monthSelect = document.getElementById('filterMonth');
    if (monthSelect) {
        const latestOption = monthSelect.querySelector('option[value]:not([value=""])');
        if (latestOption) {
            monthSelect.value = latestOption.value;
        } else {
            monthSelect.value = '';
        }
    }

    document.getElementById('filterCategory').value = '';
    setFilterType('all', null);
}

async function saveExpense() {
    try {
        const editId = document.getElementById('editItemId').value;
        let d = document.getElementById('expenseDate').value;
        if (!d) {
            const now = new Date();
            now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
            d = now.toISOString().slice(0, 16);
        }

        const c = document.getElementById('expenseCategory').value;
        const n = document.getElementById('expenseName').value.trim();
        const a = parseFloat(document.getElementById('expenseAmount').value);
        if(!n || isNaN(a) || a <= 0) return alert('กรุณากรอกข้อมูลให้ครบถ้วนครับ');

        const formattedDateStr = new Date(d).toLocaleString('th-TH');

        let targetItem = null;

        if (editId) {
            const index = expenses.findIndex(item => item.id == editId);
            if (index !== -1) {
                expenses[index] = {
                    ...expenses[index],
                    type: currentRecordType,
                    category: c,
                    name: n,
                    amount: a,
                    date: formattedDateStr,
                    rawDate: d
                };
                targetItem = expenses[index];
            }
        } else {
            targetItem = { 
                id: generateUUID(), 
                type: currentRecordType, 
                category: c, 
                name: n, 
                amount: a, 
                date: formattedDateStr, 
                rawDate: d 
            };
            expenses.push(targetItem);
        }
        
        if (targetItem) {
            await dbPutExpense(targetItem);
        }
        
        updateMonthDropdowns();
        updateAutocompleteDatalist();
        toggleForm(false);
        updateUI();
        await updateStorageMeter();
    } catch (e) {
        alert("เกิดข้อผิดพลาดในการบันทึก: " + e.message);
    }
}

function editExpense(id) {
    const item = expenses.find(i => i.id == id);
    if (!item) return;

    document.getElementById('editItemId').value = item.id;
    setRecordType(item.type || 'expense');
    document.getElementById('expenseCategory').value = item.category;
    document.getElementById('expenseName').value = item.name;
    document.getElementById('expenseAmount').value = item.amount;
    if (item.rawDate) document.getElementById('expenseDate').value = item.rawDate;

    const btnSave = document.getElementById('btnSaveRecord');
    if (btnSave) {
        btnSave.textContent = '✏️ อัปเดตรายการ';
        btnSave.className = 'btn btn-warning';
    }

    toggleForm(true);
}

async function deleteExpense(id) {
    if(confirm('คุณต้องการลบรายการนี้ใช่หรือไม่?')) {
        expenses = expenses.filter(i => i.id != id);
        await dbDeleteExpense(id);
        updateMonthDropdowns();
        updateAutocompleteDatalist();
        updateUI();
        await updateStorageMeter();
    }
}

function handleFilterChange() { currentPage = 1; updateUI(); }

function getFilteredExpenses() {
    const searchTerm = (document.getElementById('searchInput').value || '').toLowerCase();
    const filterMonth = document.getElementById('filterMonth').value;
    const filterCat = document.getElementById('filterCategory').value;

    return expenses.filter(e => {
        const itemType = e.type || 'expense';
        if (currentFilterType !== 'all' && itemType !== currentFilterType) return false;
        if (searchTerm && !(e.name || '').toLowerCase().includes(searchTerm)) return false;
        
        const monthStr = getItemMonthStr(e);
        if (filterMonth && monthStr !== filterMonth) return false;
        if (filterCat && e.category !== filterCat) return false;
        return true;
    }).sort((a, b) => {
        const dA = a.rawDate ? new Date(a.rawDate) : new Date(0);
        const dB = b.rawDate ? new Date(b.rawDate) : new Date(0);
        return dB - dA;
    });
}

function changePage(direction) { currentPage += direction; updateUI(); }

function escapeHTML(str) {
    if (!str) return '';
    return String(str).replace(/[&<>"']/g, function(m) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m];
    });
}

function updateUI() {
    try {
        const list = document.getElementById('expenseList');
        if (!list) return;
        list.innerHTML = '';
        const filteredExpenses = getFilteredExpenses();
        
        let totalAmount = 0;
        if (currentFilterType === 'income') {
            totalAmount = filteredExpenses.reduce((sum, item) => sum + (item.amount || 0), 0);
        } else if (currentFilterType === 'expense') {
            totalAmount = filteredExpenses.reduce((sum, item) => sum + (item.amount || 0), 0);
        } else {
            totalAmount = filteredExpenses.reduce((sum, item) => {
                return (item.type === 'income') ? sum + (item.amount || 0) : sum - (item.amount || 0);
            }, 0);
        }
        
        const totalAmountEl = document.getElementById('totalAmount');
        if (totalAmountEl) {
            totalAmountEl.innerHTML = totalAmount.toLocaleString('th-TH', {minimumFractionDigits: 2}) + ' <span style="font-size:16px;">บาท</span>';
            if (currentFilterType === 'income') totalAmountEl.style.color = '#34d399';
            else if (currentFilterType === 'expense') totalAmountEl.style.color = '#f87171';
            else totalAmountEl.style.color = '#38bdf8';
        }

        const totalPages = Math.ceil(filteredExpenses.length / itemsPerPage) || 1;
        const startIndex = (currentPage - 1) * itemsPerPage;
        const itemsToShow = filteredExpenses.slice(startIndex, startIndex + itemsPerPage);
        
        const pageInfo = document.getElementById('pageInfo');
        if (pageInfo) pageInfo.textContent = `หน้า ${currentPage} / ${totalPages}`;
        
        const btnPrev = document.getElementById('btnPrev');
        const btnNext = document.getElementById('btnNext');
        if (btnPrev) btnPrev.disabled = currentPage === 1;
        if (btnNext) btnNext.disabled = currentPage === totalPages || totalPages === 0;
        
        if (itemsToShow.length === 0) {
            list.innerHTML = '<li style="justify-content:center; color:var(--text-sub); border:none;">ไม่มีรายการข้อมูล</li>';
            return;
        }

        itemsToShow.forEach(i => {
            const color = getCategoryBorderColor(i.category);
            const isInc = i.type === 'income';
            list.innerHTML += `
            <li style="border-left: 4px solid ${color}">
                <div class="item-details">
                    <div class="item-title-row">
                        <strong>${escapeHTML(i.name)}</strong>
                        <span class="category-badge" style="background-color: ${color}">${escapeHTML(i.category)}</span>
                    </div>
                    <span class="item-date">📅 ${escapeHTML(i.date)}</span>
                </div>
                <div class="item-right">
                    <span class="item-amount ${isInc ? 'amount-income' : 'amount-expense'}">${isInc ? '+' : '-'}${Number(i.amount||0).toLocaleString('th-TH', {minimumFractionDigits: 2})} บ.</span>
                    <div class="item-actions">
                        <button class="btn-edit" onclick="editExpense('${i.id}')">✏️</button>
                        <button class="btn-delete" onclick="deleteExpense('${i.id}')">🗑️</button>
                    </div>
                </div>
            </li>`;
        });
    } catch (e) {
        console.error("UI Update error:", e);
    }
}
