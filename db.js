/* =========================================================
   db.js — State หลัก, IndexedDB, Storage Meter และ Import/Export
   ========================================================= */

// ลงทะเบียน Service Worker สำหรับใช้งานแบบ Offline (PWA)
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch((err) => {
            console.warn('Service Worker registration skipped:', err);
        });
    });
}

let expenses = [];
let budgets = {};
let defaultCategories = {
    income: ["💰 เงินเดือน/โบนัส", "💼 งานเสริม/ธุรกิจ", "📈 การลงทุน", "🎁 ได้รับมา/อื่นๆ"],
    expense: ["🍔 อาหาร/เครื่องดื่ม", "🚗 การเดินทาง", "🛒 ช้อปปิ้ง", "🏠 สาธารณูปโภค", "🎬 บันเทิง", "💊 สุขภาพ/ยา", "📦 อื่นๆ"]
};
let categories = defaultCategories;

const defaultQuickTemplates = [
    { id: 'tpl-coffee', type: 'expense', name: 'กาแฟ', amount: 60, category: '🍔 อาหาร/เครื่องดื่ม' },
    { id: 'tpl-lunch', type: 'expense', name: 'ข้าวกลางวัน', amount: 65, category: '🍔 อาหาร/เครื่องดื่ม' },
    { id: 'tpl-commute', type: 'expense', name: 'ค่าเดินทาง', amount: 45, category: '🚗 การเดินทาง' }
];
let quickTemplates = [];
let recurringItems = [];
let geminiModel = 'gemini-3.5-flash-lite';
let lastBackupAt = null;
let backupReminderDismissedUntil = null;
const BACKUP_REMINDER_DAYS = 14;

/* =========================================================
   Dark Mode Theme Management
   ========================================================= */
function applyTheme(theme) {
    const isDark = theme === 'dark';
    if (isDark) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');

    const btn = document.getElementById('btnThemeToggle');
    if (btn) btn.textContent = isDark ? '☀️' : '🌙';

    const metaTheme = document.getElementById('metaThemeColor');
    if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0f172a' : '#10b981');

    if (typeof Chart !== 'undefined' && Chart.defaults) {
        Chart.defaults.color = isDark ? '#cbd5e1' : '#334155';
        Chart.defaults.borderColor = isDark ? '#334155' : '#e2e8f0';
    }
}

async function toggleTheme() {
    const isCurrentlyDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const nextTheme = isCurrentlyDark ? 'light' : 'dark';
    applyTheme(nextTheme);
    try {
        localStorage.setItem('appTheme', nextTheme);
        await dbSetSetting('appTheme', nextTheme);
    } catch (e) {}

    const dashTab = document.getElementById('tab-dashboard');
    if (dashTab && dashTab.classList.contains('active') && typeof renderDashboard === 'function') {
        renderDashboard();
    }
    showToast(nextTheme === 'dark' ? 'เปลี่ยนเป็นโหมดมืดแล้ว 🌙' : 'เปลี่ยนเป็นโหมดสว่างแล้ว ☀️', 'info');
}

/* =========================================================
   Backup Reminder (แจ้งเตือนสำรองข้อมูลอัตโนมัติ)
   ========================================================= */
async function recordBackupTimestamp() {
    lastBackupAt = new Date().toISOString();
    backupReminderDismissedUntil = null;
    try {
        localStorage.setItem('lastBackupAt', lastBackupAt);
        localStorage.removeItem('backupReminderDismissedUntil');
        await dbSetSetting('lastBackupAt', lastBackupAt);
        await dbSetSetting('backupReminderDismissedUntil', null);
    } catch (e) {}
    renderBackupReminder();
    updateLastBackupInfoUI();
}

async function dismissBackupReminder() {
    const until = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    backupReminderDismissedUntil = until;
    try {
        localStorage.setItem('backupReminderDismissedUntil', until);
        await dbSetSetting('backupReminderDismissedUntil', until);
    } catch (e) {}
    renderBackupReminder();
    showToast('จะเตือนสำรองข้อมูลอีกครั้งใน 7 วัน', 'info');
}

function updateLastBackupInfoUI() {
    const el = document.getElementById('lastBackupInfoText');
    if (!el) return;
    if (!lastBackupAt) {
        el.textContent = '💾 สำรองข้อมูลล่าสุด: ยังไม่เคยสำรองข้อมูล';
        return;
    }
    const dt = new Date(lastBackupAt);
    const daysAgo = Math.floor((Date.now() - dt.getTime()) / (1000 * 60 * 60 * 24));
    const dateText = dt.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
    el.textContent = `💾 สำรองข้อมูลล่าสุด: ${dateText} (${daysAgo === 0 ? 'วันนี้' : daysAgo + ' วันที่แล้ว'})`;
}

function renderBackupReminder() {
    const container = document.getElementById('backupReminderBanner');
    if (!container) return;

    if (!expenses || expenses.length === 0) {
        container.innerHTML = '';
        return;
    }

    if (backupReminderDismissedUntil && new Date(backupReminderDismissedUntil).getTime() > Date.now()) {
        container.innerHTML = '';
        return;
    }

    let shouldRemind = false;
    let descText = '';

    if (!lastBackupAt) {
        if (expenses.length >= 5) {
            shouldRemind = true;
            descText = `คุณมีข้อมูล ${expenses.length} รายการ และยังไม่เคยสำรองข้อมูล แนะนำให้กด Backup JSON เก็บไว้กันข้อมูลหาย`;
        }
    } else {
        const daysAgo = Math.floor((Date.now() - new Date(lastBackupAt).getTime()) / (1000 * 60 * 60 * 24));
        if (daysAgo >= BACKUP_REMINDER_DAYS) {
            shouldRemind = true;
            descText = `ไม่ได้สำรองข้อมูลมาแล้ว ${daysAgo} วัน แนะนำให้ดาวน์โหลดไฟล์ Backup JSON เก็บไว้`;
        }
    }

    if (!shouldRemind) {
        container.innerHTML = '';
        return;
    }

    container.innerHTML = `
    <div class="backup-reminder-banner">
        <div class="backup-reminder-title">💾 ถึงเวลาสำรองข้อมูลแล้ว</div>
        <div class="backup-reminder-desc">${descText}</div>
        <div class="backup-reminder-actions">
            <button type="button" class="btn-backup-now" onclick="exportToJSON()">💾 Backup (JSON) ทันที</button>
            <button type="button" class="btn-backup-later" onclick="dismissBackupReminder()">เตือนใน 7 วัน</button>
        </div>
    </div>`;
}

let currentPage = 1;
const itemsPerPage = 10;
let currentRecordType = 'expense'; 
let currentFilterType = 'all'; 
let dashboardViewMode = 'month';

let compareChartInstance = null;
let categoryChartInstance = null;
let stackedTrendChartInstance = null;

/* =========================================================
   Toast Notification & Custom Confirm/Info Modal
   ========================================================= */
function showToast(message, type = 'success', action = null) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    const icons = { success: '✅', error: '❌', warning: '⚠️', info: 'ℹ️' };
    const textSpan = document.createElement('span');
    textSpan.className = 'toast-msg';
    textSpan.textContent = `${icons[type] || ''} ${message}`.trim();
    toast.appendChild(textSpan);

    let dismissed = false;
    const dismiss = () => {
        if (dismissed) return;
        dismissed = true;
        toast.classList.add('toast-hide');
        setTimeout(() => toast.remove(), 220);
    };

    if (action && action.label && typeof action.onClick === 'function') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'toast-action-btn';
        btn.textContent = action.label;
        btn.onclick = () => {
            action.onClick();
            dismiss();
        };
        toast.appendChild(btn);
    }

    container.appendChild(toast);
    const duration = action ? 5500 : 3200;
    setTimeout(dismiss, duration);
}

let _modalResolve = null;

function showConfirm(message, options = {}) {
    return new Promise((resolve) => {
        const overlay = document.getElementById('appModalOverlay');
        const titleEl = document.getElementById('appModalTitle');
        const bodyEl = document.getElementById('appModalBody');
        const cancelBtn = document.getElementById('appModalCancelBtn');
        const confirmBtn = document.getElementById('appModalConfirmBtn');

        if (!overlay || !titleEl || !bodyEl || !cancelBtn || !confirmBtn) {
            resolve(options.infoOnly ? true : window.confirm(message));
            return;
        }

        _modalResolve = resolve;
        titleEl.textContent = options.title || (options.infoOnly ? 'รายละเอียด' : 'ยืนยันการทำรายการ');
        bodyEl.textContent = message;
        confirmBtn.textContent = options.confirmText || (options.infoOnly ? 'ปิด' : 'ยืนยัน');
        cancelBtn.textContent = options.cancelText || 'ยกเลิก';
        cancelBtn.style.display = options.infoOnly ? 'none' : 'inline-flex';
        confirmBtn.className = options.danger ? 'btn-modal-confirm danger' : 'btn-modal-confirm';

        overlay.classList.add('open');
    });
}

function resolveAppModal(result) {
    const overlay = document.getElementById('appModalOverlay');
    if (overlay) overlay.classList.remove('open');
    if (_modalResolve) {
        const fn = _modalResolve;
        _modalResolve = null;
        fn(result);
    }
}

/* =========================================================
   IndexedDB Management Core
   ========================================================= */
const DB_NAME = 'HanspendDB';
const DB_VERSION = 1;
let db = null;

function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = (event) => {
            const database = event.target.result;
            if (!database.objectStoreNames.contains('expenses')) {
                const expenseStore = database.createObjectStore('expenses', { keyPath: 'id' });
                expenseStore.createIndex('rawDate', 'rawDate', { unique: false });
                expenseStore.createIndex('type', 'type', { unique: false });
            }
            if (!database.objectStoreNames.contains('settings')) {
                database.createObjectStore('settings', { keyPath: 'key' });
            }
        };
        request.onsuccess = (event) => {
            db = event.target.result;
            resolve(db);
        };
        request.onerror = (event) => {
            reject(event.target.error);
        };
    });
}

function dbGetSetting(key) {
    return new Promise((resolve) => {
        if (!db) return resolve(null);
        const tx = db.transaction('settings', 'readonly');
        const store = tx.objectStore('settings');
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result ? req.result.value : null);
        req.onerror = () => resolve(null);
    });
}

function dbSetSetting(key, value) {
    return new Promise((resolve, reject) => {
        if (!db) return resolve();
        const tx = db.transaction('settings', 'readwrite');
        const store = tx.objectStore('settings');
        const req = store.put({ key, value });
        req.onsuccess = () => resolve();
        req.onerror = (e) => reject(e);
    });
}

function dbGetAllExpenses() {
    return new Promise((resolve, reject) => {
        if (!db) return resolve([]);
        const tx = db.transaction('expenses', 'readonly');
        const store = tx.objectStore('expenses');
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = (e) => reject(e);
    });
}

function dbPutExpense(item) {
    return new Promise((resolve, reject) => {
        if (!db) return resolve();
        const tx = db.transaction('expenses', 'readwrite');
        const store = tx.objectStore('expenses');
        const req = store.put(item);
        req.onsuccess = () => resolve();
        req.onerror = (e) => reject(e);
    });
}

function dbDeleteExpense(id) {
    return new Promise((resolve, reject) => {
        if (!db) return resolve();
        const tx = db.transaction('expenses', 'readwrite');
        const store = tx.objectStore('expenses');
        const req = store.delete(id);
        req.onsuccess = () => resolve();
        req.onerror = (e) => reject(e);
    });
}

function dbClearAndBatchPutExpenses(items) {
    return new Promise((resolve, reject) => {
        if (!db) return resolve();
        const tx = db.transaction('expenses', 'readwrite');
        const store = tx.objectStore('expenses');
        store.clear();
        items.forEach(item => store.put(item));
        tx.oncomplete = () => resolve();
        tx.onerror = (e) => reject(e);
    });
}

/* =========================================================
   Storage Estimate Meter
   ========================================================= */
function formatBytes(bytes, decimals = 2) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

async function updateStorageMeter() {
    try {
        if (navigator.storage && navigator.storage.estimate) {
            const estimate = await navigator.storage.estimate();
            const usage = estimate.usage || 0;
            const quota = estimate.quota || 0;
            const free = Math.max(0, quota - usage);
            const percent = quota > 0 ? ((usage / quota) * 100) : 0;

            const usedText = document.getElementById('storageUsedText');
            const freeText = document.getElementById('storageFreeText');
            const totalText = document.getElementById('storageTotalText');
            const percentText = document.getElementById('storagePercentText');
            const bar = document.getElementById('storageProgressBar');

            if (usedText) usedText.textContent = formatBytes(usage);
            if (freeText) freeText.textContent = formatBytes(free);
            if (totalText) totalText.textContent = 'ความจุทั้งหมด: ' + formatBytes(quota);
            if (percentText) percentText.textContent = percent.toFixed(2) + '%';
            
            if (bar) {
                bar.style.width = Math.min(100, Math.max(1, percent)).toFixed(2) + '%';
                bar.className = 'progress-bar-fill';
                if (percent >= 90) bar.classList.add('danger');
                else if (percent >= 75) bar.classList.add('warning');
            }
        } else {
            const usedText = document.getElementById('storageUsedText');
            if (usedText) usedText.textContent = 'เบราว์เซอร์ไม่รองรับ API ตรวจวัดพื้นที่';
        }
    } catch (err) {
        console.error("Storage estimate error:", err);
    }
}

/* =========================================================
   Data Loading & Migration (localStorage -> IndexedDB)
   ========================================================= */
async function loadAllData() {
    try {
        await openDatabase();

        const localExp = localStorage.getItem('myExpensesData');
        const localBudgets = localStorage.getItem('myBudgetsData');
        const localCats = localStorage.getItem('myCustomCategories');
        const localKey = localStorage.getItem('geminiApiKey');

        const dbExp = await dbGetAllExpenses();
        const dbBudgets = await dbGetSetting('budgets');
        const dbCats = await dbGetSetting('categories');
        const dbKey = await dbGetSetting('geminiApiKey');
        const dbTemplates = await dbGetSetting('quickTemplates');
        const dbRecurring = await dbGetSetting('recurringItems');
        const dbModel = await dbGetSetting('geminiModel');
        const dbTheme = await dbGetSetting('appTheme');
        const dbLastBackup = await dbGetSetting('lastBackupAt');
        const dbBackupDismissed = await dbGetSetting('backupReminderDismissedUntil');

        // Migrate expenses if IndexedDB is empty but localStorage has data
        if (dbExp.length === 0 && localExp) {
            try {
                const parsed = JSON.parse(localExp);
                if (Array.isArray(parsed) && parsed.length > 0) {
                    expenses = parsed;
                    await dbClearAndBatchPutExpenses(expenses);
                }
            } catch(e) { console.error("Migration expense error", e); }
        } else {
            expenses = dbExp || [];
        }

        // Migrate budgets
        if (!dbBudgets && localBudgets) {
            try {
                budgets = JSON.parse(localBudgets) || {};
                await dbSetSetting('budgets', budgets);
            } catch(e) {}
        } else {
            budgets = dbBudgets || {};
        }

        // Migrate categories
        if (!dbCats && localCats) {
            try {
                categories = JSON.parse(localCats) || defaultCategories;
                await dbSetSetting('categories', categories);
            } catch(e) {}
        } else {
            categories = dbCats || defaultCategories;
        }

        // Load Quick Templates & Recurring Items
        quickTemplates = Array.isArray(dbTemplates) ? dbTemplates : [...defaultQuickTemplates];
        recurringItems = Array.isArray(dbRecurring) ? dbRecurring : [];

        // Load Theme & Backup Reminder metadata
        const savedTheme = dbTheme || localStorage.getItem('appTheme') || 'light';
        applyTheme(savedTheme);
        lastBackupAt = dbLastBackup || localStorage.getItem('lastBackupAt') || null;
        backupReminderDismissedUntil = dbBackupDismissed || localStorage.getItem('backupReminderDismissedUntil') || null;

        // Migrate Gemini API Key & Model
        let apiKeyVal = dbKey;
        if (!apiKeyVal && localKey) {
            apiKeyVal = localKey;
            await dbSetSetting('geminiApiKey', apiKeyVal);
        }

        if (apiKeyVal && document.getElementById('geminiApiKey')) {
            document.getElementById('geminiApiKey').value = apiKeyVal;
        }

        geminiModel = dbModel || localStorage.getItem('geminiModel') || 'gemini-3.5-flash-lite';
        if (document.getElementById('geminiModelSelect')) {
            document.getElementById('geminiModelSelect').value = geminiModel;
        }
    } catch (e) {
        console.error("Storage load error:", e);
        expenses = [];
        budgets = {};
        categories = defaultCategories;
        quickTemplates = [...defaultQuickTemplates];
        recurringItems = [];
    }
}

function generateUUID() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return Date.now().toString(36) + Math.random().toString(36).substring(2);
}

function normalizeData() {
    expenses.forEach(e => {
        if (!e.id) e.id = generateUUID();
        if (!e.type) {
            const isInc = categories.income ? categories.income.some(cat => e.category && e.category.trim() === cat.trim()) : false;
            e.type = isInc ? 'income' : 'expense';
        }
    });
}

/* =========================================================
   Export / Import (JSON & CSV)
   ========================================================= */
function exportToJSON() {
    try {
        if (expenses.length === 0) return showToast('ไม่มีข้อมูลให้ส่งออก', 'warning');
        const backupData = { expenses, budgets, categories, quickTemplates, recurringItems };
        const dataStr = JSON.stringify(backupData, null, 2);
        const blob = new Blob([dataStr], {type: 'application/json;charset=utf-8;'});
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `backup_money_data_${new Date().toISOString().slice(0,10)}.json`;
        link.click();
        recordBackupTimestamp();
        showToast('ส่งออกไฟล์ Backup (JSON) เรียบร้อยแล้ว');
    } catch(e) { showToast('ส่งออกไม่สำเร็จ: ' + e.message, 'error'); }
}

function exportToExcel() {
    try {
        if (expenses.length === 0) return showToast('ไม่มีข้อมูลให้ส่งออก', 'warning');
        let csv = "\uFEFFลำดับ,ประเภท,วันที่,หมวดหมู่,รายการ,จำนวนเงิน\n";
        expenses.forEach((i, idx) => {
            const cleanName = `"${(i.name||'').replace(/"/g, '""')}"`;
            const cleanCat = `"${(i.category||'').replace(/"/g, '""')}"`;
            const cleanType = `"${i.type === 'income' ? 'รายรับ':'รายจ่าย'}"`;
            const cleanDate = `"${(i.date||'').replace(/"/g, '""')}"`;
            csv += `${idx+1},${cleanType},${cleanDate},${cleanCat},${cleanName},${i.amount}\n`;
        });
        const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
        const link = document.createElement("a"); 
        link.href = URL.createObjectURL(blob); 
        link.download = "รายรับ_รายจ่าย_ทั้งหมด.csv"; 
        link.click();
        recordBackupTimestamp();
        showToast('ส่งออกไฟล์ CSV เรียบร้อยแล้ว');
    } catch(e) { showToast('ส่งออกไม่สำเร็จ: ' + e.message, 'error'); }
}

function handleImportFile(event) {
    try {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async function(e) {
            try {
                let content = e.target.result;
                if (!content) return showToast('ไฟล์ไม่มีข้อมูล', 'warning');

                content = content.replace(/^\uFEFF/, '').trim();
                let isJsonImported = false;

                // Try JSON First
                try {
                    const parsedData = JSON.parse(content);
                    let importList = Array.isArray(parsedData) ? parsedData : parsedData.expenses;

                    if (parsedData.budgets) {
                        budgets = { ...budgets, ...parsedData.budgets };
                        await dbSetSetting('budgets', budgets);
                        localStorage.setItem('myBudgetsData', JSON.stringify(budgets));
                    }
                    if (parsedData.categories) {
                        categories = parsedData.categories;
                        await dbSetSetting('categories', categories);
                        localStorage.setItem('myCustomCategories', JSON.stringify(categories));
                    }
                    if (Array.isArray(parsedData.quickTemplates)) {
                        quickTemplates = parsedData.quickTemplates;
                        await dbSetSetting('quickTemplates', quickTemplates);
                    }
                    if (Array.isArray(parsedData.recurringItems)) {
                        recurringItems = parsedData.recurringItems;
                        await dbSetSetting('recurringItems', recurringItems);
                    }

                    if (Array.isArray(importList)) {
                        let importCount = 0;
                        for (const item of importList) {
                            const isDuplicate = expenses.some(exp => (exp.id && item.id && exp.id === item.id) || (exp.date === item.date && exp.name === item.name && exp.amount === item.amount));
                            if (!isDuplicate && item.name && item.amount) {
                                if (!item.id) item.id = generateUUID();
                                if (!item.type) item.type = 'expense';
                                expenses.push(item);
                                await dbPutExpense(item);
                                importCount++;
                            }
                        }

                        normalizeData(); 
                        updateMonthDropdowns(); 
                        updateFilterCategoryDropdown(); 
                        updateAutocompleteDatalist(); 
                        if (typeof renderQuickTemplates === 'function') renderQuickTemplates();
                        if (typeof renderRecurringDueBanner === 'function') renderRecurringDueBanner();
                        updateUI();
                        await updateStorageMeter();
                        showToast(`นำเข้าข้อมูลสำเร็จ! (เพิ่มใหม่ ${importCount} รายการ)`);
                        isJsonImported = true;
                    }
                } catch (err) {
                    // Fallback to CSV
                }

                // Fallback to CSV
                if (!isJsonImported) {
                    const lines = content.split('\n').filter(line => line.trim() !== '');
                    if (lines.length > 1) {
                        let importCount = 0; 
                        const newExpenses = [];
                        for (let i = 1; i < lines.length; i++) {
                            const row = lines[i].split(/,(?=(?:(?:[^"]*"){2})*[^"]*$)/).map(s => s.replace(/(^"|"$)/g, '').replace(/""/g, '"'));
                            if (row.length >= 5) {
                                let type = row.length >= 6 && row[1] === 'รายรับ' ? 'income' : 'expense';
                                let dateStr = row.length === 5 ? row[1] : row[2];
                                let category = row.length === 5 ? row[2] : row[3];
                                let name = row.length === 5 ? row[3] : row[4];
                                let amount = parseFloat(row.length === 5 ? row[4] : row[5]);

                                if (isNaN(amount)) continue;
                                const isDuplicate = expenses.some(exp => exp.date === dateStr && exp.category === category && exp.name === name && exp.amount === amount);
                                if (isDuplicate) continue;

                                let id = generateUUID();
                                let rawDate = "";
                                try {
                                    const parts = dateStr.split(' ');
                                    const dParts = parts[0].split('/'); const tParts = parts[1] ? parts[1].split(':') : ['00','00'];
                                    if (dParts.length === 3) {
                                        let y = parseInt(dParts[2]);
                                        if (y > 2500) y -= 543; 
                                        const dateObj = new Date(y, parseInt(dParts[1]) - 1, parseInt(dParts[0]), parseInt(tParts[0]), parseInt(tParts[1]));
                                        rawDate = `${dateObj.getFullYear()}-${String(dateObj.getMonth()+1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}T${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')}`;
                                    }
                                } catch(err) {}
                                const newItem = { id, type, category, name, amount, date: dateStr, rawDate };
                                newExpenses.push(newItem);
                                importCount++;
                            }
                        }
                        if (importCount > 0) {
                            const ok = await showConfirm(`พบข้อมูลใหม่จาก CSV จำนวน ${importCount} รายการ ต้องการนำเข้าเลยหรือไม่?`, {
                                title: 'นำเข้าข้อมูล CSV',
                                confirmText: 'นำเข้าข้อมูล'
                            });
                            if (ok) {
                                for (const item of newExpenses) {
                                    expenses.push(item);
                                    await dbPutExpense(item);
                                }
                                normalizeData(); 
                                updateMonthDropdowns(); 
                                updateFilterCategoryDropdown(); 
                                updateAutocompleteDatalist(); 
                                updateUI(); 
                                await updateStorageMeter();
                                showToast(`นำเข้า CSV สำเร็จ! (+${importCount} รายการ)`);
                            }
                        } else {
                            showToast('ไม่พบข้อมูลใหม่สำหรับนำเข้า (อาจมีอยู่ในระบบแล้ว)', 'info');
                        }
                    } else {
                        showToast('ไฟล์ไม่ถูกต้องหรือไม่รองรับ (กรุณาใช้ไฟล์ .json หรือ .csv)', 'error');
                    }
                }
            } catch(e) {
                showToast('นำเข้าไฟล์ไม่สำเร็จ: ' + e.message, 'error');
            }
            event.target.value = ''; 
        };
        reader.readAsText(file, 'UTF-8');
    } catch(e) {
        showToast('เกิดข้อผิดพลาดในการเปิดไฟล์: ' + e.message, 'error');
    }
}
