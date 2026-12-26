/* =========================================================
   reports.js — ปฏิทิน, แดชบอร์ด, กราฟแนวโน้ม และตัวช่วยช่วงเดือน
   ========================================================= */

function setDashboardViewMode(mode) {
    dashboardViewMode = mode;
    document.getElementById('viewModeMonth').classList.toggle('active', mode === 'month');
    document.getElementById('viewModeYear').classList.toggle('active', mode === 'year');
    
    document.getElementById('monthSelectorGroup').style.display = mode === 'month' ? 'block' : 'none';
    document.getElementById('yearSelectorGroup').style.display = mode === 'year' ? 'block' : 'none';
    document.getElementById('budgetCardSection').style.display = mode === 'month' ? 'block' : 'none';

    renderDashboard();
}

function getCategoryColor(cat) {
    if (!cat) return 'rgba(148, 163, 184, 0.85)';
    if (cat.includes('อาหาร') || cat.includes('เครื่องดื่ม')) return 'rgba(245, 158, 11, 0.85)';
    if (cat.includes('เดินทาง') || cat.includes('รถ')) return 'rgba(14, 165, 233, 0.85)';
    if (cat.includes('ช้อปปิ้ง')) return 'rgba(244, 63, 94, 0.85)';
    if (cat.includes('สาธารณูปโภค') || cat.includes('บ้าน')) return 'rgba(16, 185, 129, 0.85)';
    if (cat.includes('บันเทิง') || cat.includes('เล่น')) return 'rgba(168, 85, 247, 0.85)';
    if (cat.includes('สุขภาพ') || cat.includes('ยา')) return 'rgba(239, 68, 68, 0.85)';
    if (cat.includes('เงินเดือน') || cat.includes('โบนัส') || cat.includes('งานเสริม') || cat.includes('ลงทุน') || cat.includes('ได้รับ')) return 'rgba(16, 185, 129, 0.85)';
    return 'rgba(148, 163, 184, 0.85)'; 
}

function getCategoryBorderColor(cat) {
    if (!cat) return '#94a3b8';
    if (cat.includes('อาหาร') || cat.includes('เครื่องดื่ม')) return '#f59e0b';
    if (cat.includes('เดินทาง') || cat.includes('รถ')) return '#0ea5e9';
    if (cat.includes('ช้อปปิ้ง')) return '#f43f5e';
    if (cat.includes('สาธารณูปโภค') || cat.includes('บ้าน')) return '#10b981';
    if (cat.includes('บันเทิง') || cat.includes('เล่น')) return '#a855f7';
    if (cat.includes('สุขภาพ') || cat.includes('ยา')) return '#ef4444';
    if (cat.includes('เงินเดือน') || cat.includes('งานเสริม')) return '#10b981';
    return '#94a3b8';
}

function getItemMonthStr(item) {
    let y, m;
    if (item.rawDate) {
        const parts = item.rawDate.split('T')[0].split('-');
        y = parseInt(parts[0]);
        m = parseInt(parts[1]);
    } else if (item.date) {
        const parts = item.date.split(' ');
        const dParts = parts[0].split('/');
        if (dParts.length === 3) {
            y = parseInt(dParts[2]);
            if (y > 2500) y -= 543;
            m = parseInt(dParts[1]);
        }
    }
    if (!y || !m) {
        const dObj = new Date();
        y = dObj.getFullYear();
        m = dObj.getMonth() + 1;
    }
    return y + '-' + String(m).padStart(2, '0');
}

function updateMonthDropdowns() {
    const monthSet = new Set();
    const yearSet = new Set();

    if(expenses.length === 0) {
        const now = new Date();
        monthSet.add(now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0'));
        yearSet.add(now.getFullYear().toString());
    } else {
        expenses.forEach(e => {
            const mStr = getItemMonthStr(e);
            if (mStr) {
                monthSet.add(mStr);
                yearSet.add(mStr.split('-')[0]);
            }
        });
    }

    const monthsArr = Array.from(monthSet).sort().reverse();
    const yearsArr = Array.from(yearSet).sort().reverse();
    const monthsTH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
    
    let optionsHtml = '';
    monthsArr.forEach(m => {
        const [y, mStr] = m.split('-');
        const displayStr = monthsTH[parseInt(mStr)-1] + ' ' + (parseInt(y)+543);
        optionsHtml += `<option value="${m}">${displayStr}</option>`;
    });

    let yearOptionsHtml = '';
    yearsArr.forEach(y => {
        yearOptionsHtml += `<option value="${y}">ปี พ.ศ. ${(parseInt(y)+543)}</option>`;
    });

    const latestMonth = monthsArr.length > 0 ? monthsArr[0] : '';
    const latestYear = yearsArr.length > 0 ? yearsArr[0] : '';

    const selectors = ['monthSelector', 'filterMonth', 'calMonthSelector'];
    selectors.forEach(id => {
        const el = document.getElementById(id);
        if(el) {
            const currentVal = el.value;
            el.innerHTML = (id === 'filterMonth' ? '<option value="">ทุกเดือน</option>' : '') + optionsHtml;
            if (currentVal && monthsArr.includes(currentVal)) el.value = currentVal;
            else el.value = latestMonth;
        }
    });

    const trendSelectors = ['trendStartMonth', 'trendEndMonth'];
    trendSelectors.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            const currentVal = el.value;
            el.innerHTML = optionsHtml;
            if (currentVal && monthsArr.includes(currentVal)) {
                el.value = currentVal;
            } else if (id === 'trendStartMonth') {
                el.value = monthsArr.length > 0 ? monthsArr[Math.min(monthsArr.length - 1, 5)] : '';
            } else if (id === 'trendEndMonth') {
                el.value = latestMonth;
            }
        }
    });

    const yearEl = document.getElementById('yearSelector');
    if (yearEl) {
        const currentYearVal = yearEl.value;
        yearEl.innerHTML = yearOptionsHtml;
        if (currentYearVal && yearsArr.includes(currentYearVal)) yearEl.value = currentYearVal;
        else yearEl.value = latestYear;
    }
}

function renderCalendar() {
    try {
        const selectedMonth = document.getElementById('calMonthSelector').value;
        const grid = document.getElementById('calendarGrid');
        if (!grid) return;
        grid.innerHTML = '';

        if(!selectedMonth) return;

        const dayNames = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
        dayNames.forEach(name => {
            grid.innerHTML += `<div class="calendar-day-name">${name}</div>`;
        });
        const [year, month] = selectedMonth.split('-').map(Number);
        const firstDayIndex = new Date(year, month - 1, 1).getDay();
        const totalDays = new Date(year, month, 0).getDate();

        for (let i = 0; i < firstDayIndex; i++) {
            grid.innerHTML += `<div class="calendar-cell empty"></div>`;
        }

        const today = new Date();
        const todayStr = today.getFullYear() + '-' + (today.getMonth()+1) + '-' + today.getDate();
        
        for (let day = 1; day <= totalDays; day++) {
            let dayIncome = 0;
            let dayExpense = 0;
            let dayItems = [];
            
            expenses.forEach(e => {
                const eMonthStr = getItemMonthStr(e);
                if (eMonthStr === selectedMonth) {
                    const eDate = e.rawDate ? new Date(e.rawDate) : new Date(0);
                    if (eDate.getDate() === day) {
                        if (e.type === 'income') dayIncome += (e.amount || 0);
                        else dayExpense += (e.amount || 0);
                        dayItems.push((e.type === 'income' ? '🟢' : '🔴') + ' ' + e.name + ' (' + Number(e.amount||0).toFixed(2) + ' บ.)');
                    }
                }
            });
            const isToday = (year + '-' + month + '-' + day) === todayStr ? 'today' : '';
            
            let totalText = '';
            if (dayIncome > 0) totalText += `<div class="calendar-day-total cal-inc">+${dayIncome.toLocaleString('th-TH',{maximumFractionDigits:0})}</div>`;
            if (dayExpense > 0) totalText += `<div class="calendar-day-total cal-exp">-${dayExpense.toLocaleString('th-TH',{maximumFractionDigits:0})}</div>`;
            
            const cell = document.createElement('div');
            cell.className = `calendar-cell ${isToday}`;
            cell.innerHTML = `
                <div class="calendar-date-num">${day}</div>
                ${totalText}
            `;
            
            const tooltipMessage = dayItems.length > 0 
                ? dayItems.join('\n') 
                : 'ไม่มีรายการในวันนี้';
                
            cell.addEventListener('click', () => {
                showConfirm(tooltipMessage, {
                    title: `📋 รายการวันที่ ${day}/${month}/${year+543}`,
                    infoOnly: true,
                    confirmText: 'ปิด'
                });
            });

            grid.appendChild(cell);
        }
    } catch(e) {
        console.error("Calendar render error:", e);
    }
}

function renderStackedTrendChart() {
    if (typeof Chart === 'undefined') return;

    const startEl = document.getElementById('trendStartMonth');
    const endEl = document.getElementById('trendEndMonth');
    const ctxTrend = document.getElementById('stackedTrendChart');
    const tableContainer = document.getElementById('trendTableContainer');
    
    if (!ctxTrend || !startEl || !endEl) return;

    const startMonth = startEl.value;
    const endMonth = endEl.value;

    if (stackedTrendChartInstance) stackedTrendChartInstance.destroy();
    if (!startMonth || !endMonth) return;

    const options = Array.from(startEl.options).map(o => o.value).reverse(); 
    const startIndex = options.indexOf(startMonth);
    const endIndex = options.indexOf(endMonth);

    let selectedMonths = [];
    if (startIndex !== -1 && endIndex !== -1) {
        const minIdx = Math.min(startIndex, endIndex);
        const maxIdx = Math.max(startIndex, endIndex);
        selectedMonths = options.slice(minIdx, maxIdx + 1);
    } else {
        selectedMonths = [startMonth];
    }

    const monthsTH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const labels = selectedMonths.map(m => {
        const [y, mStr] = m.split('-');
        return monthsTH[parseInt(mStr) - 1] + ' ' + (parseInt(y) + 543).toString().slice(-2);
    });

    const categoryDataMap = {};
    const expCats = [...new Set([...(categories.expense || []), ...expenses.filter(e => e.type === 'expense').map(e => e.category)])];

    expCats.forEach(cat => {
        categoryDataMap[cat] = new Array(selectedMonths.length).fill(0);
    });

    expenses.forEach(e => {
        const itemType = e.type || 'expense';
        if (itemType === 'expense') {
            const mStr = getItemMonthStr(e);
            const monthIndex = selectedMonths.indexOf(mStr);
            if (monthIndex !== -1) {
                const cat = e.category || '📦 อื่นๆ';
                if (!categoryDataMap[cat]) {
                    categoryDataMap[cat] = new Array(selectedMonths.length).fill(0);
                }
                categoryDataMap[cat][monthIndex] += (e.amount || 0);
            }
        }
    });

    const datasets = Object.keys(categoryDataMap).map(cat => {
        return {
            label: cat,
            data: categoryDataMap[cat],
            backgroundColor: getCategoryColor(cat),
            borderColor: getCategoryBorderColor(cat),
            borderWidth: 1.5,
            borderRadius: 4
        };
    }).filter(dataset => dataset.data.some(val => val > 0));

    stackedTrendChartInstance = new Chart(ctxTrend.getContext('2d'), {
        type: 'bar',
        data: {
            labels: labels,
            datasets: datasets.length > 0 ? datasets : [{ label: 'ไม่มีข้อมูลรายจ่าย', data: new Array(selectedMonths.length).fill(0), backgroundColor: '#e2e8f0' }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                x: { stacked: true },
                y: { stacked: true, beginAtZero: true }
            },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: { boxWidth: 10, font: { size: 10, family: 'Kanit' } }
                }
            }
        }
    });

    if (tableContainer) {
        const activeCats = Object.keys(categoryDataMap).filter(cat => categoryDataMap[cat].some(val => val > 0));
        if (selectedMonths.length === 0 || activeCats.length === 0) {
            tableContainer.innerHTML = '<div style="text-align:center; font-size:12px; color:var(--text-sub); padding:12px;">ไม่มีข้อมูลรายจ่ายในช่วงเวลานี้</div>';
        } else {
            let tableHtml = '<table class="trend-table"><thead><tr><th>หมวดหมู่</th>';
            labels.forEach(lbl => {
                tableHtml += `<th>${lbl}</th>`;
            });
            tableHtml += '<th>รวม</th></tr></thead><tbody>';

            const monthTotals = new Array(selectedMonths.length).fill(0);
            let grandTotal = 0;

            activeCats.forEach(cat => {
                const color = getCategoryBorderColor(cat);
                tableHtml += `<tr><td><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};margin-right:6px;"></span>${escapeHTML(cat)}</td>`;
                let rowSum = 0;
                categoryDataMap[cat].forEach((val, idx) => {
                    rowSum += val;
                    monthTotals[idx] += val;
                    tableHtml += `<td>${val > 0 ? val.toLocaleString('th-TH', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '-'}</td>`;
                });
                grandTotal += rowSum;
                tableHtml += `<td style="font-weight:600;">${rowSum.toLocaleString('th-TH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td></tr>`;
            });

            tableHtml += '</tbody><tfoot><tr><td><strong>รวมรายจ่ายทั้งหมด</strong></td>';
            monthTotals.forEach(mTot => {
                tableHtml += `<td>${mTot.toLocaleString('th-TH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td>`;
            });
            tableHtml += `<td style="color:var(--expense-color);">${grandTotal.toLocaleString('th-TH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</td></tr></tfoot></table>`;

            tableContainer.innerHTML = tableHtml;
        }
    }
}

function renderDashboard() {
    try {
        let monthIncome = 0;
        let monthExpense = 0;
        const categorySums = {};

        const selectedMonth = document.getElementById('monthSelector').value;
        const selectedYear = document.getElementById('yearSelector').value;

        const totalLabel = document.querySelector('.total-box-label[style*="cbd5e1"]');

        expenses.forEach(e => {
            const monthStr = getItemMonthStr(e);
            const [itemYear] = monthStr.split('-');
            
            const isMatch = (dashboardViewMode === 'month' && monthStr === selectedMonth) ||
                            (dashboardViewMode === 'year' && itemYear === selectedYear);

            if (isMatch) {
                const itemType = e.type || 'expense';
                if (itemType === 'income') {
                    monthIncome += (e.amount || 0);
                } else {
                    monthExpense += (e.amount || 0);
                    if (!categorySums[e.category]) categorySums[e.category] = 0;
                    categorySums[e.category] += (e.amount || 0);
                }
            }
        });

        if (totalLabel) {
            totalLabel.textContent = dashboardViewMode === 'month' ? 'คงเหลือประจำเดือนนี้' : 'คงเหลือประจำปีนี้';
        }

        document.getElementById('dashIncome').textContent = monthIncome.toLocaleString('th-TH', {minimumFractionDigits: 2});
        document.getElementById('dashExpense').textContent = monthExpense.toLocaleString('th-TH', {minimumFractionDigits: 2});
        
        const netTotal = monthIncome - monthExpense;
        const netTotalEl = document.getElementById('dashTotal');
        if (netTotalEl) {
            netTotalEl.innerHTML = netTotal.toLocaleString('th-TH', {minimumFractionDigits: 2}) + ' <span style="font-size:16px;">บาท</span>';
            netTotalEl.style.color = netTotal >= 0 ? '#38bdf8' : '#f87171';
        }

        if (dashboardViewMode === 'month') {
            const budgetMax = budgets[selectedMonth] || 0;
            document.getElementById('budgetCurrent').textContent = monthExpense.toLocaleString('th-TH', {minimumFractionDigits: 2});
            document.getElementById('budgetMax').textContent = budgetMax.toLocaleString('th-TH', {minimumFractionDigits: 2});
            
            const progressBar = document.getElementById('budgetProgressBar');
            const statusText = document.getElementById('budgetStatusText');
            
            if (progressBar && statusText) {
                if (budgetMax > 0) {
                    const percent = Math.min((monthExpense / budgetMax) * 100, 100);
                    progressBar.style.width = percent + '%';
                    
                    progressBar.className = 'progress-bar-fill';
                    if (percent >= 100) {
                        progressBar.classList.add('danger');
                        statusText.textContent = `🚨 เกินงบไป ${(monthExpense - budgetMax).toLocaleString('th-TH', {minimumFractionDigits: 2})} บาท!`;
                        statusText.style.color = '#ef4444';
                    } else if (percent >= 80) {
                        progressBar.classList.add('warning');
                        statusText.textContent = `⚠️ ใช้ไปแล้ว ${percent.toFixed(1)}% (เหลืองบ ${(budgetMax - monthExpense).toLocaleString('th-TH', {minimumFractionDigits: 2})} บ.)`;
                        statusText.style.color = '#f59e0b';
                    } else {
                        statusText.textContent = `✅ ใช้ไปแล้ว ${percent.toFixed(1)}% (คงเหลือ ${(budgetMax - monthExpense).toLocaleString('th-TH', {minimumFractionDigits: 2})} บ.)`;
                        statusText.style.color = 'var(--primary)';
                    }
                } else {
                    progressBar.style.width = '0%';
                    statusText.textContent = 'ยังไม่ได้ตั้งงบประมาณของเดือนนี้';
                    statusText.style.color = 'var(--text-sub)';
                }
            }
        }

        if (typeof Chart !== 'undefined') {
            if(compareChartInstance) compareChartInstance.destroy();
            const ctxCompare = document.getElementById('compareChart').getContext('2d');
            compareChartInstance = new Chart(ctxCompare, {
                type: 'bar',
                data: {
                    labels: ['รายรับ', 'รายจ่าย'],
                    datasets: [{
                        data: [monthIncome, monthExpense],
                        backgroundColor: ['rgba(16, 185, 129, 0.85)', 'rgba(239, 68, 68, 0.85)'],
                        borderColor: ['#10b981', '#ef4444'],
                        borderWidth: 1.5,
                        borderRadius: 8
                    }]
                },
                options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } }
            });

            if(categoryChartInstance) categoryChartInstance.destroy();
            const ctxCategory = document.getElementById('categoryChart').getContext('2d');
            
            const catLabels = Object.keys(categorySums);
            const catData = Object.values(categorySums);
            const catColors = catLabels.map(cat => getCategoryColor(cat));
            const catBorders = catLabels.map(cat => getCategoryBorderColor(cat));

            if(catData.length === 0) {
                categoryChartInstance = new Chart(ctxCategory, {
                    type: 'doughnut',
                    data: { labels: ['ไม่มีข้อมูลรายจ่าย'], datasets: [{ data: [1], backgroundColor: ['#e2e8f0'] }] },
                    options: { responsive: true, maintainAspectRatio: false }
                });
            } else {
                categoryChartInstance = new Chart(ctxCategory, {
                    type: 'doughnut',
                    data: {
                        labels: catLabels,
                        datasets: [{ data: catData, backgroundColor: catColors, borderColor: catBorders, borderWidth: 1.5 }]
                    },
                    options: {
                        responsive: true, maintainAspectRatio: false,
                        plugins: { legend: { position: 'right', labels: { boxWidth: 12, font: { size: 11, family: 'Kanit' } } } },
                        cutout: '70%'
                    }
                });
            }

            renderStackedTrendChart();
        }
    } catch(e) {
        console.error("Dashboard render error:", e);
    }
}

/* =========================================================
   AI Spending Insights (สรุปพฤติกรรมการใช้จ่ายด้วย Gemini)
   ========================================================= */
function formatAIInsightHTML(text) {
    const escaped = escapeHTML(text);
    const lines = escaped.split('\n').map(l => l.trim()).filter(Boolean);
    let html = '';
    let inList = false;

    const formatInline = (str) => str.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    lines.forEach(line => {
        const isBullet = /^[-•*]\s+/.test(line) || /^\d+\.\s+/.test(line);
        if (isBullet) {
            if (!inList) { html += '<div class="ai-insight-list">'; inList = true; }
            const cleanLine = line.replace(/^([-•*]|\d+\.)\s+/, '').trim();
            // แยกหัวข้อตัวหนาด้านหน้า เช่น "**ภาพรวมการเงิน:** เนื้อหา..."
            const headingMatch = cleanLine.match(/^\*\*(.+?)\*\*\s*[:：]?\s*(.*)$/);
            if (headingMatch && headingMatch[2]) {
                const title = headingMatch[1].replace(/[:：]\s*$/, '');
                const body = formatInline(headingMatch[2]);
                html += `<div class="ai-insight-item"><span class="ai-insight-item-title">${title}</span><span class="ai-insight-item-text">${body}</span></div>`;
            } else {
                html += `<div class="ai-insight-item"><span class="ai-insight-item-text">${formatInline(cleanLine)}</span></div>`;
            }
        } else {
            if (inList) { html += '</div>'; inList = false; }
            html += `<p class="ai-insight-intro">${formatInline(line)}</p>`;
        }
    });
    if (inList) html += '</div>';
    return html || '<p class="ai-insight-intro">ไม่สามารถสรุปผลได้</p>';
}

async function analyzeSpendingWithAI() {
    const resultEl = document.getElementById('aiInsightResult');
    const btnEl = document.getElementById('btnAiInsight');
    if (!resultEl) return;

    try {
        const apiKey = await getSavedGeminiKey();
        if (!apiKey) {
            showToast('กรุณาระบุ Gemini API Key ในหน้าตั้งค่าก่อนใช้งานครับ', 'warning');
            return;
        }

        const isYear = dashboardViewMode === 'year';
        const periodKey = isYear
            ? document.getElementById('yearSelector')?.value
            : document.getElementById('monthSelector')?.value;

        if (!periodKey) {
            return showToast('ยังไม่มีข้อมูลช่วงเวลาสำหรับวิเคราะห์', 'warning');
        }

        const periodItems = expenses.filter(item => {
            const mStr = getItemMonthStr(item);
            if (!mStr) return false;
            return isYear ? mStr.startsWith(periodKey) : mStr === periodKey;
        });

        if (periodItems.length === 0) {
            return showToast(`ไม่มีรายการในช่วง ${periodKey} ให้วิเคราะห์`, 'info');
        }

        let totalIncome = 0;
        let totalExpense = 0;
        const catTotals = {};

        periodItems.forEach(i => {
            const amt = Number(i.amount) || 0;
            if (i.type === 'income') totalIncome += amt;
            else {
                totalExpense += amt;
                const cat = i.category || '📦 อื่นๆ';
                catTotals[cat] = (catTotals[cat] || 0) + amt;
            }
        });

        const sortedCats = Object.entries(catTotals)
            .sort((a, b) => b[1] - a[1])
            .map(([cat, amt]) => {
                const pct = totalExpense > 0 ? ((amt / totalExpense) * 100).toFixed(1) : '0.0';
                return `- ${cat}: ${amt.toLocaleString('th-TH')} บาท (${pct}%)`;
            }).join('\n');

        const topItems = periodItems
            .filter(i => i.type !== 'income')
            .sort((a, b) => (b.amount || 0) - (a.amount || 0))
            .slice(0, 5)
            .map(i => `- ${i.name} (${i.category}): ${Number(i.amount).toLocaleString('th-TH')} บาท`)
            .join('\n');

        // Previous period comparison (for month mode)
        let prevSummary = 'ไม่มีข้อมูลเดือนก่อนหน้า';
        if (!isYear && /^\d{4}-\d{2}$/.test(periodKey)) {
            const [y, m] = periodKey.split('-').map(Number);
            const prevDate = new Date(y, m - 2, 1);
            const prevKey = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
            const prevItems = expenses.filter(item => getItemMonthStr(item) === prevKey);
            if (prevItems.length > 0) {
                let prevExp = 0;
                const prevCats = {};
                prevItems.forEach(i => {
                    if (i.type !== 'income') {
                        const amt = Number(i.amount) || 0;
                        prevExp += amt;
                        prevCats[i.category || '📦 อื่นๆ'] = (prevCats[i.category || '📦 อื่นๆ'] || 0) + amt;
                    }
                });
                const diff = totalExpense - prevExp;
                const diffPct = prevExp > 0 ? ((diff / prevExp) * 100).toFixed(1) : 'N/A';
                const prevCatStr = Object.entries(prevCats)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 5)
                    .map(([c, v]) => `${c}: ${v.toLocaleString('th-TH')} บาท`)
                    .join(', ');
                prevSummary = `เดือนก่อน (${prevKey}) รายจ่ายรวม ${prevExp.toLocaleString('th-TH')} บาท (เปลี่ยนแปลง ${diff >= 0 ? '+' : ''}${diff.toLocaleString('th-TH')} บาท / ${diffPct}%)\nหมวดหลักเดือนก่อน: ${prevCatStr}`;
            }
        }

        const budgetInfo = (!isYear && budgets[periodKey])
            ? `งบประมาณที่ตั้งไว้: ${Number(budgets[periodKey]).toLocaleString('th-TH')} บาท (ใช้ไป ${((totalExpense / budgets[periodKey]) * 100).toFixed(1)}%)`
            : 'ไม่ได้ตั้งงบประมาณ';

        if (btnEl) {
            btnEl.disabled = true;
            btnEl.textContent = '⏳ กำลังวิเคราะห์...';
        }
        resultEl.style.color = 'var(--text-main)';
        resultEl.innerHTML = '🤖 Gemini กำลังวิเคราะห์พฤติกรรมการใช้จ่ายของคุณ...';

        const promptText = `คุณคือที่ปรึกษาการเงินส่วนบุคคลที่เป็นมิตรและกระชับ
ช่วยวิเคราะห์ข้อมูลรายรับ-รายจ่ายช่วง ${isYear ? 'ปี ' : 'เดือน '}${periodKey} ต่อไปนี้เป็นภาษาไทย:

- รายรับรวม: ${totalIncome.toLocaleString('th-TH')} บาท
- รายจ่ายรวม: ${totalExpense.toLocaleString('th-TH')} บาท
- คงเหลือสุทธิ: ${(totalIncome - totalExpense).toLocaleString('th-TH')} บาท
- ${budgetInfo}
- จำนวนรายการทั้งหมด: ${periodItems.length} รายการ

สัดส่วนรายจ่ายแยกหมวดหมู่:
${sortedCats || '- ไม่มีรายจ่าย'}

5 รายการรายจ่ายสูงสุด:
${topItems || '- ไม่มีรายจ่าย'}

เทียบช่วงก่อนหน้า:
${prevSummary}

กรุณาสรุปเป็นข้อๆ สั้น กระชับ อ่านง่ายบนมือถือ (ไม่เกิน 4-5 ข้อ):
1. ภาพรวมสุขภาพการเงินและอัตราการออม (รวมถึงการเทียบกับเดือนก่อนถ้ามีข้อมูล)
2. หมวดหมู่ที่ใช้จ่ายโดดเด่นหรือควรระวัง
3. คำแนะนำที่ทำได้จริง 1-2 ข้อเพื่อช่วยประหยัดในเดือนถัดไป`;

        const aiText = await callGeminiAPI([{ text: promptText }], { temperature: 0.4 });
        resultEl.innerHTML = formatAIInsightHTML(aiText);
        showToast('AI วิเคราะห์ข้อมูลเสร็จเรียบร้อย!');
    } catch (error) {
        console.error('AI Insight Error:', error);
        resultEl.innerHTML = `<span style="color:#b91c1c;">❌ ไม่สามารถวิเคราะห์ได้: ${escapeHTML(error.message)}</span>`;
        showToast('วิเคราะห์ด้วย AI ไม่สำเร็จ: ' + error.message, 'error');
    } finally {
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.textContent = '✨ วิเคราะห์ด้วย AI';
        }
    }
}

