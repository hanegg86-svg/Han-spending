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
        updateRecurringCategoryDropdown();
        renderQuickTemplates();
        renderRecurringDueBanner();
        renderBackupReminder();
        updateLastBackupInfoUI();
        updateUI();
        await updateStorageMeter();
    } catch (err) {
        console.error("Initialization error:", err);
    }
};

async function getSavedGeminiKey() {
    let apiKey = await dbGetSetting('geminiApiKey');
    if (!apiKey) apiKey = localStorage.getItem('geminiApiKey');
    return (apiKey || '').trim();
}

async function saveGeminiKey() {
    try {
        const key = document.getElementById('geminiApiKey').value.trim();
        await dbSetSetting('geminiApiKey', key);
        localStorage.setItem('geminiApiKey', key);
        await updateStorageMeter();
        showToast('บันทึก Gemini API Key เรียบร้อยแล้ว!');
    } catch(e) { showToast('ไม่สามารถบันทึกได้: ' + e.message, 'error'); }
}

function toggleApiKeyVisibility() {
    const input = document.getElementById('geminiApiKey');
    const btn = document.getElementById('btnToggleApiKey');
    if (!input) return;
    const isMasked = input.classList.toggle('masked-secret-input');
    if (btn) btn.textContent = isMasked ? '👁️' : '🙈';
}

async function saveGeminiModel() {
    try {
        const sel = document.getElementById('geminiModelSelect');
        if (!sel) return;
        geminiModel = sel.value;
        await dbSetSetting('geminiModel', geminiModel);
        localStorage.setItem('geminiModel', geminiModel);
        showToast(`เปลี่ยนโมเดล AI เป็น ${geminiModel} แล้ว`, 'info');
    } catch(e) { showToast('ไม่สามารถบันทึกโมเดลได้: ' + e.message, 'error'); }
}

async function callGeminiAPI(parts, generationConfig = { temperature: 0.2 }) {
    const apiKey = await getSavedGeminiKey();
    if (!apiKey) {
        throw new Error('NO_API_KEY');
    }

    const model = geminiModel || 'gemini-3.5-flash-lite';
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [{ parts }],
            generationConfig
        })
    });

    const data = await response.json();
    if (response.ok && data.candidates && data.candidates[0]?.content?.parts?.[0]?.text) {
        return data.candidates[0].content.parts[0].text.trim();
    }
    throw new Error(data.error?.message || `HTTP ${response.status}`);
}

async function autoClassifyWithAI(isManual = false) {
    try {
        const apiKey = await getSavedGeminiKey();
        const nameInput = document.getElementById('expenseName').value.trim();
        const catSelect = document.getElementById('expenseCategory');

        if (!nameInput) return;
        if (!apiKey) {
            if (isManual) showToast('กรุณาระบุ Gemini API Key ในหน้าตั้งค่าก่อนใช้งานครับ', 'warning');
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

        const promptText = `คุณคือระบบจัดหมวดหมู่รายการเงินรายรับ-รายจ่ายอัจฉริยะ\n\nหมวดหมู่ที่อนุญาตให้เลือกใช้ (${currentRecordType}):\n[${allowedCategories.join(', ')}]\n\nตัวอย่างการจัดหมวดหมู่จากประวัติเก่าของผู้ใช้:\n${historyExamples}\n\nโจทย์: จงระบุหมวดหมู่ที่เหมาะสมที่สุดสำหรับรายการชื่อ: "${nameInput}"\nเงื่อนไข:\n- ต้องเลือกคำตอบที่ตรงกับชื่อหมวดหมู่ที่อยู่ในลิสต์หมวดหมู่ที่อนุญาตเท่านั้น\n- ตอบเฉพาะชื่อหมวดหมู่ตรงๆ ห้ามมีเครื่องหมายอัญประกาศ คำอธิบาย หรือข้อความอื่นเสริมเด็ดขาด`;

        catSelect.style.opacity = "0.5";

        const predictedCategory = await callGeminiAPI([{ text: promptText }], { temperature: 0.1 });
        const matchedCategory = allowedCategories.find(cat => cat.trim() === predictedCategory);
        if (matchedCategory) {
            catSelect.value = matchedCategory;
            if (isManual) showToast(`AI จัดหมวดหมู่เป็น "${matchedCategory}"`, 'info');
        } else if (isManual) {
            showToast('AI ไม่สามารถจับคู่หมวดหมู่ได้ชัดเจน', 'warning');
        }
    } catch (error) {
        console.error('Gemini Classification Error:', error);
        if (isManual) showToast('จัดหมวดหมู่ด้วย AI ไม่สำเร็จ: ' + error.message, 'error');
    } finally {
        const catSelect = document.getElementById('expenseCategory');
        if (catSelect) catSelect.style.opacity = "1";
    }
}

/* =========================================================
   Gemini Vision: Slip / Receipt Scanner
   ========================================================= */
function compressImageToBase64(file, maxDim = 1024, quality = 0.82) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('อ่านไฟล์รูปภาพไม่สำเร็จ'));
        reader.onload = (e) => {
            const img = new Image();
            img.onerror = () => reject(new Error('ไฟล์รูปภาพไม่ถูกต้อง'));
            img.onload = () => {
                let w = img.width;
                let h = img.height;
                if (w > maxDim || h > maxDim) {
                    if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
                    else { w = Math.round((w * maxDim) / h); h = maxDim; }
                }
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                const dataUrl = canvas.toDataURL('image/jpeg', quality);
                resolve({
                    dataUrl,
                    base64: dataUrl.split(',')[1],
                    mimeType: 'image/jpeg'
                });
            };
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

let pendingSlipBatch = [];

function getLocalNowRawDate() {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
}

function isPotentialDuplicateExpense(name, amount, rawDate) {
    if (!amount) return false;
    const dayPrefix = (rawDate || '').slice(0, 10);
    const normName = (name || '').trim().toLowerCase();
    return expenses.some(exp => {
        if (Math.abs(Number(exp.amount) - Number(amount)) > 0.01) return false;
        if (rawDate && exp.rawDate && exp.rawDate.slice(0, 16) === rawDate.slice(0, 16)) return true;
        if (dayPrefix && exp.rawDate && exp.rawDate.slice(0, 10) === dayPrefix && (exp.name || '').trim().toLowerCase() === normName) return true;
        return false;
    });
}

async function scanSingleSlipImage(file) {
    const { dataUrl, base64, mimeType } = await compressImageToBase64(file);
    const currentYear = new Date().getFullYear();

    const promptText = `คุณคือระบบอ่านสลิปโอนเงินและใบเสร็จของไทย
จงดึงข้อมูลจากรูปภาพนี้แล้วตอบกลับเป็น JSON ล้วนเท่านั้น (ห้ามใส่ markdown หรือข้อความอื่น) ตามโครงสร้างนี้:
{
  "type": "expense" หรือ "income",
  "name": "ชื่อร้านค้า/ผู้รับโอน หรือสรุปรายการสั้นๆ ไม่เกิน 40 ตัวอักษร",
  "amount": ตัวเลขจำนวนเงิน (เช่น 150.50),
  "date": "YYYY-MM-DDTHH:mm" (ปี ค.ศ. เท่านั้น หากในสลิปเป็น พ.ศ. ให้ลบ 543 เช่น 2569 -> 2026; หากไม่พบวันที่ให้ใช้ปี ${currentYear} หรือเว้นว่าง ""),
  "category": "เลือก 1 ชื่อที่ตรงที่สุดจากลิสต์หมวดหมู่ด้านล่าง"
}

หมวดหมู่รายจ่ายที่อนุญาต: [${(categories.expense || []).join(', ')}]
หมวดหมู่รายรับที่อนุญาต: [${(categories.income || []).join(', ')}]`;

    const rawText = await callGeminiAPI([
        { text: promptText },
        { inline_data: { mime_type: mimeType, data: base64 } }
    ], { temperature: 0.1 });

    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error('ไม่สามารถแปลงผลลัพธ์จาก AI เป็นข้อมูลรายการได้');

    const parsed = JSON.parse(jsonMatch[0]);
    const detectedType = parsed.type === 'income' ? 'income' : 'expense';
    const allowed = categories[detectedType] || [];
    let matchedCategory = allowed[0] || '📦 อื่นๆ';
    if (parsed.category) {
        const exact = allowed.find(c => c.trim() === String(parsed.category).trim())
            || allowed.find(c => c.includes(String(parsed.category).trim()));
        if (exact) matchedCategory = exact;
    }

    const amount = parsed.amount !== undefined && !isNaN(parseFloat(parsed.amount)) ? parseFloat(parsed.amount) : 0;
    const rawDate = (parsed.date && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(parsed.date))
        ? parsed.date.slice(0, 16)
        : getLocalNowRawDate();
    const name = parsed.name ? String(parsed.name).trim() : (file.name || 'รายการจากสลิป');
    const isDuplicate = isPotentialDuplicateExpense(name, amount, rawDate);

    return {
        id: 'slip-' + generateUUID(),
        fileName: file.name || 'slip.jpg',
        dataUrl,
        type: detectedType,
        name,
        amount,
        rawDate,
        category: matchedCategory,
        selected: amount > 0 && !isDuplicate,
        isDuplicate,
        error: amount > 0 ? null : 'ไม่พบยอดเงินในรูปภาพ'
    };
}

async function handleSlipScan(event) {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const statusEl = document.getElementById('slipScanStatus');
    const btnEl = document.getElementById('btnSlipScan');

    try {
        const apiKey = await getSavedGeminiKey();
        if (!apiKey) {
            showToast('กรุณาระบุ Gemini API Key ในหน้าตั้งค่าก่อนสแกนสลิปครับ', 'warning');
            return;
        }

        // โหมด 1 รูป: กรอกลงฟอร์มทันทีเหมือนเดิม
        if (files.length === 1) {
            pendingSlipBatch = [];
            renderSlipBatchReview();

            if (btnEl) btnEl.textContent = '⏳ กำลังอ่าน...';
            if (statusEl) {
                statusEl.classList.add('show');
                statusEl.innerHTML = '<span>🤖 Gemini กำลังอ่านข้อมูลจากสลิป...</span>';
            }

            const result = await scanSingleSlipImage(files[0]);
            setRecordType(result.type);
            if (result.name) document.getElementById('expenseName').value = result.name;
            if (result.amount > 0) document.getElementById('expenseAmount').value = result.amount;
            if (result.rawDate) document.getElementById('expenseDate').value = result.rawDate;
            if (result.category) document.getElementById('expenseCategory').value = result.category;

            if (statusEl) {
                const dupNote = result.isDuplicate ? ' <span class="slip-dup-badge">⚠️ อาจซ้ำกับของเดิม</span>' : '';
                statusEl.innerHTML = `<img src="${result.dataUrl}" class="slip-preview-thumb" alt="slip"><span>✅ อ่านสลิปสำเร็จ! ตรวจสอบข้อมูลด้านล่างแล้วกดบันทึกได้เลย${dupNote}</span>`;
            }
            showToast('สแกนสลิปสำเร็จ! ตรวจสอบข้อมูลแล้วกดบันทึกได้เลย');
            return;
        }

        // โหมดหลายรูป: สแกนทีละรูปและแสดง Batch Review
        pendingSlipBatch = [];
        renderSlipBatchReview();

        let successCount = 0;
        for (let i = 0; i < files.length; i++) {
            const f = files[i];
            if (btnEl) btnEl.textContent = `⏳ ${i + 1}/${files.length}`;
            if (statusEl) {
                statusEl.classList.add('show');
                statusEl.innerHTML = `<span>🤖 กำลังสแกนสลิปที่ <strong>${i + 1} / ${files.length}</strong> (${escapeHTML(f.name)})...</span>`;
            }

            try {
                const item = await scanSingleSlipImage(f);
                pendingSlipBatch.push(item);
                if (!item.error) successCount++;
            } catch (err) {
                console.error('Batch slip error:', f.name, err);
                pendingSlipBatch.push({
                    id: 'slip-' + generateUUID(),
                    fileName: f.name || `รูปที่ ${i + 1}`,
                    dataUrl: '',
                    type: 'expense',
                    name: f.name || `รูปที่ ${i + 1}`,
                    amount: 0,
                    rawDate: getLocalNowRawDate(),
                    category: '',
                    selected: false,
                    isDuplicate: false,
                    error: err.message || 'อ่านรูปไม่สำเร็จ'
                });
            }
            renderSlipBatchReview();
        }

        if (statusEl) {
            statusEl.classList.add('show');
            statusEl.innerHTML = `<span>✅ สแกนครบ ${files.length} รูป (สำเร็จ ${successCount} รูป) — ตรวจสอบรายการด้านล่างแล้วกดบันทึกทั้งหมดได้เลย</span>`;
        }
        showToast(`สแกนสำเร็จ ${successCount}/${files.length} รูป!`);
    } catch (error) {
        console.error('Slip Scan Error:', error);
        if (statusEl) {
            statusEl.classList.add('show');
            statusEl.innerHTML = `<span style="color:#b91c1c;">❌ สแกนสลิปไม่สำเร็จ: ${escapeHTML(error.message)}</span>`;
        }
        showToast('สแกนสลิปไม่สำเร็จ: ' + error.message, 'error');
    } finally {
        if (btnEl) btnEl.textContent = '✨ เลือกรูป';
        event.target.value = '';
    }
}

function renderSlipBatchReview() {
    const container = document.getElementById('slipBatchReview');
    if (!container) return;

    if (!pendingSlipBatch || pendingSlipBatch.length === 0) {
        container.innerHTML = '';
        return;
    }

    const selectedCount = pendingSlipBatch.filter(i => i.selected && !i.error && i.amount > 0).length;
    const listHtml = pendingSlipBatch.map(item => {
        if (item.error) {
            return `
            <div class="slip-batch-item is-error">
                <div class="slip-batch-meta">
                    <div class="slip-batch-title">❌ ${escapeHTML(item.fileName)}</div>
                    <div class="slip-batch-sub" style="color:#b91c1c;">${escapeHTML(item.error)}</div>
                </div>
                <button type="button" class="slip-batch-icon-btn" title="ลบออก" onclick="removeSlipBatchItem('${escapeHTML(item.id)}')">✕</button>
            </div>`;
        }

        const isInc = item.type === 'income';
        const allowedCats = categories[item.type] || [];
        const catOptions = allowedCats.map(cat =>
            `<option value="${escapeHTML(cat)}" ${cat === item.category ? 'selected' : ''}>${escapeHTML(cat)}</option>`
        ).join('');
        const displayDate = item.rawDate ? new Date(item.rawDate).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '';

        return `
        <div class="slip-batch-item">
            <input type="checkbox" class="slip-batch-check" ${item.selected ? 'checked' : ''} onchange="toggleSlipBatchItem('${escapeHTML(item.id)}')">
            ${item.dataUrl ? `<img src="${item.dataUrl}" class="slip-preview-thumb" alt="slip">` : ''}
            <div class="slip-batch-meta">
                <div class="slip-batch-title">
                    <span>${escapeHTML(item.name)}</span>
                    ${item.isDuplicate ? '<span class="slip-dup-badge">⚠️ อาจซ้ำ</span>' : ''}
                </div>
                <div class="slip-batch-sub">
                    <strong style="color:${isInc ? 'var(--income-color)' : 'var(--expense-color)'};">${isInc ? '+' : '-'}${Number(item.amount).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บ.</strong>
                    • ${escapeHTML(displayDate)}
                </div>
                <select class="slip-batch-cat-select" onchange="updateSlipBatchCategory('${escapeHTML(item.id)}', this.value)">${catOptions}</select>
            </div>
            <div class="slip-batch-item-actions">
                <button type="button" class="slip-batch-icon-btn" title="ดึงไปแก้ในฟอร์ม" onclick="loadSlipBatchItemToForm('${escapeHTML(item.id)}')">✏️</button>
                <button type="button" class="slip-batch-icon-btn" title="ลบออก" onclick="removeSlipBatchItem('${escapeHTML(item.id)}')">✕</button>
            </div>
        </div>`;
    }).join('');

    container.innerHTML = `
        <div class="slip-batch-header">
            <span>📋 ผลสแกนหลายสลิป (เลือก ${selectedCount}/${pendingSlipBatch.length} รายการ)</span>
            <button type="button" class="slip-batch-clear-btn" onclick="clearSlipBatch()">ล้างทั้งหมด</button>
        </div>
        <div class="slip-batch-list">${listHtml}</div>
        <button type="button" class="btn btn-success" style="padding: 10px; font-size: 13px;" ${selectedCount === 0 ? 'disabled' : ''} onclick="saveSelectedSlipBatch()">
            💾 บันทึกที่เลือกทั้งหมด (${selectedCount} รายการ)
        </button>`;
}

function toggleSlipBatchItem(id) {
    const item = pendingSlipBatch.find(i => i.id === id);
    if (!item || item.error) return;
    item.selected = !item.selected;
    renderSlipBatchReview();
}

function updateSlipBatchCategory(id, newCat) {
    const item = pendingSlipBatch.find(i => i.id === id);
    if (item) item.category = newCat;
}

function removeSlipBatchItem(id) {
    pendingSlipBatch = pendingSlipBatch.filter(i => i.id !== id);
    renderSlipBatchReview();
}

function clearSlipBatch() {
    pendingSlipBatch = [];
    renderSlipBatchReview();
    const statusEl = document.getElementById('slipScanStatus');
    if (statusEl) {
        statusEl.classList.remove('show');
        statusEl.innerHTML = '';
    }
}

function loadSlipBatchItemToForm(id) {
    const item = pendingSlipBatch.find(i => i.id === id);
    if (!item) return;
    setRecordType(item.type);
    document.getElementById('expenseName').value = item.name;
    document.getElementById('expenseAmount').value = item.amount;
    if (item.rawDate) document.getElementById('expenseDate').value = item.rawDate;
    if (item.category) document.getElementById('expenseCategory').value = item.category;
    pendingSlipBatch = pendingSlipBatch.filter(i => i.id !== id);
    renderSlipBatchReview();
    showToast(`ดึง "${item.name}" ลงฟอร์มแล้ว แก้ไขแล้วกดบันทึกได้เลย`, 'info');
}

async function saveSelectedSlipBatch() {
    const toSave = pendingSlipBatch.filter(i => i.selected && !i.error && i.amount > 0);
    if (toSave.length === 0) return showToast('กรุณาเลือกรายการที่ต้องการบันทึกอย่างน้อย 1 รายการ', 'warning');

    const createdItems = [];
    for (const item of toSave) {
        const rawDate = item.rawDate || getLocalNowRawDate();
        const record = {
            id: generateUUID(),
            type: item.type || 'expense',
            category: item.category || (categories[item.type || 'expense']?.[0] || '📦 อื่นๆ'),
            name: item.name,
            amount: Number(item.amount),
            date: new Date(rawDate).toLocaleString('th-TH'),
            rawDate
        };
        expenses.push(record);
        await dbPutExpense(record);
        createdItems.push(record);
    }

    const savedIds = new Set(toSave.map(i => i.id));
    pendingSlipBatch = pendingSlipBatch.filter(i => !savedIds.has(i.id));
    renderSlipBatchReview();

    updateMonthDropdowns();
    updateAutocompleteDatalist();
    updateUI();
    await updateStorageMeter();

    if (pendingSlipBatch.length === 0) {
        toggleForm(false);
    }

    showToast(`บันทึกจากสลิปทั้งหมด ${createdItems.length} รายการแล้ว!`, 'success', {
        label: 'เลิกทำ',
        onClick: async () => {
            const idSet = new Set(createdItems.map(c => c.id));
            expenses = expenses.filter(e => !idSet.has(e.id));
            for (const c of createdItems) {
                await dbDeleteExpense(c.id);
            }
            updateMonthDropdowns();
            updateAutocompleteDatalist();
            updateUI();
            await updateStorageMeter();
            showToast(`ยกเลิกการบันทึก ${createdItems.length} รายการแล้ว`, 'info');
        }
    });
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
    const tplCheck = document.getElementById('saveAsTemplateCheck');
    if (tplCheck) tplCheck.checked = false;
    pendingSlipBatch = [];
    renderSlipBatchReview();
    const statusEl = document.getElementById('slipScanStatus');
    if (statusEl) {
        statusEl.classList.remove('show');
        statusEl.innerHTML = '';
    }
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
    if (tabId === 'record') {
        renderQuickTemplates();
        renderRecurringDueBanner();
        renderBackupReminder();
    }
    if (tabId === 'dashboard') renderDashboard();
    if (tabId === 'calendar') renderCalendar();
    if (tabId === 'settings') {
        renderCategoryManager();
        updateRecurringCategoryDropdown();
        renderRecurringManager();
        updateLastBackupInfoUI();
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
    
    if (!name) return showToast('กรุณาระบุชื่อหมวดหมู่ด้วยครับ', 'warning');
    if (categories[type].includes(name)) return showToast('มีหมวดหมู่นี้อยู่แล้ว', 'warning');

    categories[type].push(name);
    try {
        await dbSetSetting('categories', categories);
        localStorage.setItem('myCustomCategories', JSON.stringify(categories));
    } catch(e) {}
    document.getElementById('newCatName').value = '';
    
    setRecordType(currentRecordType);
    updateFilterCategoryDropdown();
    updateRecurringCategoryDropdown();
    renderCategoryManager();
    await updateStorageMeter();
    showToast(`เพิ่มหมวดหมู่ "${name}" สำเร็จ!`);
}

async function removeCategory(type, catName) {
    const ok = await showConfirm(`คุณต้องการลบหมวดหมู่ "${catName}" ใช่หรือไม่?`, {
        title: 'ลบหมวดหมู่',
        confirmText: 'ลบหมวดหมู่',
        danger: true
    });
    if (ok) {
        categories[type] = categories[type].filter(c => c !== catName);
        try {
            await dbSetSetting('categories', categories);
            localStorage.setItem('myCustomCategories', JSON.stringify(categories));
        } catch(e) {}
        setRecordType(currentRecordType);
        updateFilterCategoryDropdown();
        updateRecurringCategoryDropdown();
        renderCategoryManager();
        await updateStorageMeter();
        showToast(`ลบหมวดหมู่ "${catName}" แล้ว`, 'info');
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
    if (!month) return showToast('กรุณาเลือกเดือนก่อนครับ', 'warning');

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
            showToast(`ตั้งงบเดือน ${month} เป็น ${val.toLocaleString('th-TH')} บาทแล้ว`);
        } else {
            showToast('กรุณากรอกตัวเลขจำนวนเงินให้ถูกต้อง', 'warning');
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
        if(!n || isNaN(a) || a <= 0) return showToast('กรุณากรอกข้อมูลให้ครบถ้วนครับ', 'warning');

        const saveAsTpl = document.getElementById('saveAsTemplateCheck')?.checked;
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

        if (saveAsTpl) {
            const exists = quickTemplates.some(t => t.type === currentRecordType && t.name === n && Number(t.amount) === a);
            if (!exists) {
                quickTemplates.push({
                    id: 'tpl-' + generateUUID(),
                    type: currentRecordType,
                    name: n,
                    amount: a,
                    category: c
                });
                await dbSetSetting('quickTemplates', quickTemplates);
                renderQuickTemplates();
            }
        }
        
        updateMonthDropdowns();
        updateAutocompleteDatalist();
        toggleForm(false);
        updateUI();
        await updateStorageMeter();
        showToast(editId ? `อัปเดตรายการ "${n}" แล้ว` : `บันทึก "${n}" (${a.toLocaleString('th-TH')} บ.) แล้ว`);
    } catch (e) {
        showToast("เกิดข้อผิดพลาดในการบันทึก: " + e.message, 'error');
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
    const deletedItem = expenses.find(i => i.id == id);
    if (!deletedItem) return;

    expenses = expenses.filter(i => i.id != id);
    await dbDeleteExpense(id);
    updateMonthDropdowns();
    updateAutocompleteDatalist();
    updateUI();
    await updateStorageMeter();

    showToast(`ลบ "${deletedItem.name}" แล้ว`, 'info', {
        label: 'เลิกทำ',
        onClick: async () => {
            expenses.push(deletedItem);
            await dbPutExpense(deletedItem);
            updateMonthDropdowns();
            updateAutocompleteDatalist();
            updateUI();
            await updateStorageMeter();
            showToast(`กู้คืน "${deletedItem.name}" เรียบร้อยแล้ว`);
        }
    });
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

/* =========================================================
   Quick Templates (ปุ่มลัดจดด่วน)
   ========================================================= */
function renderQuickTemplates() {
    const listEl = document.getElementById('quickTemplatesList');
    if (!listEl) return;

    if (!quickTemplates || quickTemplates.length === 0) {
        listEl.innerHTML = '<span style="font-size:12px; color:var(--text-sub); padding:4px 0;">ยังไม่มีปุ่มลัด กด "+ เพิ่มปุ่มลัด" เพื่อสร้างรายการที่ใช้บ่อย</span>';
        return;
    }

    listEl.innerHTML = quickTemplates.map(tpl => {
        const isInc = tpl.type === 'income';
        const sign = isInc ? '+' : '-';
        return `
        <div class="template-chip ${isInc ? 'income' : 'expense'}" onclick="applyQuickTemplate('${escapeHTML(tpl.id)}')">
            <span>${escapeHTML(tpl.name)}</span>
            <span class="template-chip-amount">${sign}${Number(tpl.amount || 0).toLocaleString('th-TH')}฿</span>
            <button type="button" class="template-delete-btn" title="ลบปุ่มลัด" onclick="deleteQuickTemplate('${escapeHTML(tpl.id)}', event)">✕</button>
        </div>`;
    }).join('');
}

function openFormForTemplate() {
    toggleForm(true);
    const tplCheck = document.getElementById('saveAsTemplateCheck');
    if (tplCheck) tplCheck.checked = true;
    const nameInput = document.getElementById('expenseName');
    if (nameInput) nameInput.focus();
}

async function applyQuickTemplate(tplId) {
    const tpl = quickTemplates.find(t => t.id === tplId);
    if (!tpl) return;

    const now = new Date();
    const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    const rawDate = localNow.toISOString().slice(0, 16);
    const formattedDateStr = now.toLocaleString('th-TH');

    const newItem = {
        id: generateUUID(),
        type: tpl.type || 'expense',
        category: tpl.category || (categories[tpl.type || 'expense']?.[0] || '📦 อื่นๆ'),
        name: tpl.name,
        amount: Number(tpl.amount),
        date: formattedDateStr,
        rawDate
    };

    expenses.push(newItem);
    await dbPutExpense(newItem);
    updateMonthDropdowns();
    updateAutocompleteDatalist();
    updateUI();
    await updateStorageMeter();

    showToast(`จดด่วน "${newItem.name}" (${newItem.amount.toLocaleString('th-TH')} บ.) แล้ว`, 'success', {
        label: 'เลิกทำ',
        onClick: async () => {
            expenses = expenses.filter(e => e.id !== newItem.id);
            await dbDeleteExpense(newItem.id);
            updateMonthDropdowns();
            updateAutocompleteDatalist();
            updateUI();
            await updateStorageMeter();
            showToast(`ยกเลิกรายการ "${newItem.name}" แล้ว`, 'info');
        }
    });
}

async function deleteQuickTemplate(tplId, event) {
    if (event) event.stopPropagation();
    const tpl = quickTemplates.find(t => t.id === tplId);
    if (!tpl) return;

    quickTemplates = quickTemplates.filter(t => t.id !== tplId);
    await dbSetSetting('quickTemplates', quickTemplates);
    renderQuickTemplates();
    showToast(`ลบปุ่มลัด "${tpl.name}" แล้ว`, 'info', {
        label: 'เลิกทำ',
        onClick: async () => {
            quickTemplates.push(tpl);
            await dbSetSetting('quickTemplates', quickTemplates);
            renderQuickTemplates();
        }
    });
}

/* =========================================================
   Recurring Transactions (รายการประจำทุกเดือน)
   ========================================================= */
function getCurrentYearMonth() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getPendingRecurringForMonth(ym) {
    return (recurringItems || []).filter(r => r.lastAppliedMonth !== ym && r.lastSkippedMonth !== ym);
}

function renderRecurringDueBanner() {
    const banner = document.getElementById('recurringDueBanner');
    if (!banner) return;

    const ym = getCurrentYearMonth();
    const todayDay = new Date().getDate();
    const pending = getPendingRecurringForMonth(ym);

    if (pending.length === 0) {
        banner.innerHTML = '';
        return;
    }

    const itemsHtml = pending.map(r => {
        const isInc = r.type === 'income';
        const isDue = todayDay >= (Number(r.dayOfMonth) || 1);
        const badge = isDue
            ? `<span class="recurring-due-badge">ครบกำหนดวันที่ ${r.dayOfMonth}</span>`
            : `<span class="recurring-due-badge upcoming">ทุกวันที่ ${r.dayOfMonth}</span>`;
        return `
        <div class="recurring-banner-item">
            <div style="min-width:0;">
                <div style="font-weight:600; color:var(--text-main);">${escapeHTML(r.name)} ${badge}</div>
                <div style="font-size:11px; color:var(--text-sub);">${escapeHTML(r.category)} • <strong style="color:${isInc ? 'var(--income-color)' : 'var(--expense-color)'};">${isInc ? '+' : '-'}${Number(r.amount || 0).toLocaleString('th-TH')} บ.</strong></div>
            </div>
            <div class="recurring-banner-actions">
                <button type="button" class="btn-rec-apply" onclick="applyRecurringItem('${escapeHTML(r.id)}')">ลงบัญชี</button>
                <button type="button" class="btn-rec-skip" onclick="skipRecurringForMonth('${escapeHTML(r.id)}')">ข้าม</button>
            </div>
        </div>`;
    }).join('');

    banner.innerHTML = `
    <div class="recurring-banner">
        <div class="recurring-banner-header">
            <span>🔁 รายการประจำเดือนนี้รอลงบัญชี (${pending.length})</span>
            ${pending.length > 1 ? `<button type="button" class="btn-rec-apply" onclick="applyAllDueRecurring()">ลงทั้งหมด</button>` : ''}
        </div>
        <div class="recurring-banner-list">${itemsHtml}</div>
    </div>`;
}

function buildRecurringExpenseRecord(rec, ym) {
    const [yStr, mStr] = ym.split('-');
    const year = parseInt(yStr, 10);
    const monthIdx = parseInt(mStr, 10) - 1;
    const maxDay = new Date(year, monthIdx + 1, 0).getDate();
    const day = Math.min(Math.max(1, Number(rec.dayOfMonth) || 1), maxDay);
    const dateObj = new Date(year, monthIdx, day, 9, 0);
    const rawDate = `${year}-${mStr}-${String(day).padStart(2, '0')}T09:00`;
    return {
        id: generateUUID(),
        type: rec.type || 'expense',
        category: rec.category,
        name: rec.name,
        amount: Number(rec.amount),
        date: dateObj.toLocaleString('th-TH'),
        rawDate
    };
}

async function applyRecurringItem(recId) {
    const rec = recurringItems.find(r => r.id === recId);
    if (!rec) return;

    const ym = getCurrentYearMonth();
    const prevApplied = rec.lastAppliedMonth || null;
    const newItem = buildRecurringExpenseRecord(rec, ym);

    expenses.push(newItem);
    await dbPutExpense(newItem);
    rec.lastAppliedMonth = ym;
    await dbSetSetting('recurringItems', recurringItems);

    updateMonthDropdowns();
    updateAutocompleteDatalist();
    renderRecurringDueBanner();
    renderRecurringManager();
    updateUI();
    await updateStorageMeter();

    showToast(`ลงบัญชีรายการประจำ "${rec.name}" แล้ว`, 'success', {
        label: 'เลิกทำ',
        onClick: async () => {
            expenses = expenses.filter(e => e.id !== newItem.id);
            await dbDeleteExpense(newItem.id);
            rec.lastAppliedMonth = prevApplied;
            await dbSetSetting('recurringItems', recurringItems);
            updateMonthDropdowns();
            renderRecurringDueBanner();
            renderRecurringManager();
            updateUI();
            await updateStorageMeter();
            showToast(`ยกเลิกรายการประจำ "${rec.name}" แล้ว`, 'info');
        }
    });
}

async function applyAllDueRecurring() {
    const ym = getCurrentYearMonth();
    const pending = getPendingRecurringForMonth(ym);
    if (pending.length === 0) return;

    for (const rec of pending) {
        const newItem = buildRecurringExpenseRecord(rec, ym);
        expenses.push(newItem);
        await dbPutExpense(newItem);
        rec.lastAppliedMonth = ym;
    }
    await dbSetSetting('recurringItems', recurringItems);

    updateMonthDropdowns();
    updateAutocompleteDatalist();
    renderRecurringDueBanner();
    renderRecurringManager();
    updateUI();
    await updateStorageMeter();
    showToast(`ลงบัญชีรายการประจำทั้งหมด ${pending.length} รายการเรียบร้อยแล้ว!`);
}

async function skipRecurringForMonth(recId) {
    const rec = recurringItems.find(r => r.id === recId);
    if (!rec) return;

    rec.lastSkippedMonth = getCurrentYearMonth();
    await dbSetSetting('recurringItems', recurringItems);
    renderRecurringDueBanner();
    showToast(`ข้ามรายการ "${rec.name}" สำหรับเดือนนี้แล้ว`, 'info');
}

function updateRecurringCategoryDropdown() {
    const typeEl = document.getElementById('recType');
    const catEl = document.getElementById('recCategory');
    if (!typeEl || !catEl) return;
    const type = typeEl.value || 'expense';
    catEl.innerHTML = (categories[type] || []).map(cat => `<option value="${cat}">${cat}</option>`).join('');
}

async function addRecurringItem() {
    const type = document.getElementById('recType')?.value || 'expense';
    const category = document.getElementById('recCategory')?.value || '';
    const name = (document.getElementById('recName')?.value || '').trim();
    const amount = parseFloat(document.getElementById('recAmount')?.value);
    const dayOfMonth = Math.min(31, Math.max(1, parseInt(document.getElementById('recDay')?.value, 10) || 1));

    if (!name || isNaN(amount) || amount <= 0) {
        return showToast('กรุณากรอกชื่อรายการและจำนวนเงินให้ครบถ้วนครับ', 'warning');
    }

    recurringItems.push({
        id: 'rec-' + generateUUID(),
        type,
        category,
        name,
        amount,
        dayOfMonth,
        lastAppliedMonth: null,
        lastSkippedMonth: null
    });

    await dbSetSetting('recurringItems', recurringItems);
    document.getElementById('recName').value = '';
    document.getElementById('recAmount').value = '';
    renderRecurringManager();
    renderRecurringDueBanner();
    await updateStorageMeter();
    showToast(`เพิ่มรายการประจำ "${name}" (ทุกวันที่ ${dayOfMonth}) แล้ว`);
}

async function deleteRecurringItem(recId) {
    const rec = recurringItems.find(r => r.id === recId);
    if (!rec) return;

    const ok = await showConfirm(`ต้องการลบรายการประจำ "${rec.name}" ใช่หรือไม่?`, {
        title: 'ลบรายการประจำ',
        confirmText: 'ลบรายการ',
        danger: true
    });
    if (!ok) return;

    recurringItems = recurringItems.filter(r => r.id !== recId);
    await dbSetSetting('recurringItems', recurringItems);
    renderRecurringManager();
    renderRecurringDueBanner();
    await updateStorageMeter();
    showToast(`ลบรายการประจำ "${rec.name}" แล้ว`, 'info');
}

function renderRecurringManager() {
    const container = document.getElementById('recurringManagerList');
    if (!container) return;

    if (!recurringItems || recurringItems.length === 0) {
        container.innerHTML = '<div style="font-size:12px; color:var(--text-sub); padding:8px 0;">ยังไม่มีรายการประจำ (เช่น ค่าเช่า ค่าเน็ต เงินเดือน)</div>';
        return;
    }

    const ym = getCurrentYearMonth();
    container.innerHTML = recurringItems.map(r => {
        const isInc = r.type === 'income';
        const doneThisMonth = r.lastAppliedMonth === ym;
        return `
        <div class="category-manager-item">
            <div>
                <div style="font-weight:600;">${escapeHTML(r.name)} <small style="color:var(--text-sub);">(ทุกวันที่ ${r.dayOfMonth})</small></div>
                <div style="font-size:11px; color:var(--text-sub);">
                    ${escapeHTML(r.category)} •
                    <strong style="color:${isInc ? 'var(--income-color)' : 'var(--expense-color)'};">${isInc ? '+' : '-'}${Number(r.amount || 0).toLocaleString('th-TH')} บ.</strong>
                    ${doneThisMonth ? '<span style="color:var(--primary); font-weight:600;"> • ลงเดือนนี้แล้ว ✓</span>' : ''}
                </div>
            </div>
            <button type="button" class="btn-delete" onclick="deleteRecurringItem('${escapeHTML(r.id)}')">ลบ</button>
        </div>`;
    }).join('');
}

