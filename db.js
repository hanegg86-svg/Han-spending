/* =========================================================
   db.js — State หลัก, IndexedDB, Storage Meter และ Import/Export
   ========================================================= */

// คำสั่งล้างแคชเก่าใน Browser Storage ทันทีที่โหลด
if ('caches' in window) {
    caches.keys().then(names => {
        for (let name of names) caches.delete(name);
    });
}
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then(registrations => {
        for (let r of registrations) r.unregister();
    });
}

let expenses = [];
let budgets = {};
let defaultCategories = {
    income: ["💰 เงินเดือน/โบนัส", "💼 งานเสริม/ธุรกิจ", "📈 การลงทุน", "🎁 ได้รับมา/อื่นๆ"],
    expense: ["🍔 อาหาร/เครื่องดื่ม", "🚗 การเดินทาง", "🛒 ช้อปปิ้ง", "🏠 สาธารณูปโภค", "🎬 บันเทิง", "💊 สุขภาพ/ยา", "📦 อื่นๆ"]
};
let categories = defaultCategories;

let currentPage = 1;
const itemsPerPage = 10;
let currentRecordType = 'expense'; 
let currentFilterType = 'all'; 
let dashboardViewMode = 'month';

let compareChartInstance = null;
let categoryChartInstance = null;
let stackedTrendChartInstance = null;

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

        // Migrate Gemini API Key
        let apiKeyVal = dbKey;
        if (!apiKeyVal && localKey) {
            apiKeyVal = localKey;
            await dbSetSetting('geminiApiKey', apiKeyVal);
        }

        if (apiKeyVal && document.getElementById('geminiApiKey')) {
            document.getElementById('geminiApiKey').value = apiKeyVal;
        }
    } catch (e) {
        console.error("Storage load error:", e);
        expenses = [];
        budgets = {};
        categories = defaultCategories;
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
        if (expenses.length === 0) return alert('ไม่มีข้อมูลให้ส่งออก');
        const backupData = { expenses, budgets, categories };
        const dataStr = JSON.stringify(backupData, null, 2);
        const blob = new Blob([dataStr], {type: 'application/json;charset=utf-8;'});
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = `backup_money_data_${new Date().toISOString().slice(0,10)}.json`;
        link.click();
    } catch(e) { alert('ส่งออกไม่สำเร็จ: ' + e.message); }
}

function exportToExcel() {
    try {
        if (expenses.length === 0) return alert('ไม่มีข้อมูลให้ส่งออก');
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
    } catch(e) { alert('ส่งออกไม่สำเร็จ: ' + e.message); }
}

function handleImportFile(event) {
    try {
        const file = event.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async function(e) {
            try {
                let content = e.target.result;
                if (!content) return alert('ไฟล์ไม่มีข้อมูล');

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
                        updateUI();
                        await updateStorageMeter();
                        alert(`นำเข้าข้อมูลสำเร็จ! (เพิ่มข้อมูลใหม่ ${importCount} รายการ)`);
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
                        if (importCount > 0 && confirm(`นำเข้าข้อมูลจาก CSV สำเร็จ! เพิ่มข้อมูลใหม่ ${importCount} รายการ?`)) {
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
                            alert('นำเข้าสำเร็จ!');
                        } else if (importCount === 0) {
                            alert('ไม่พบข้อมูลใหม่สำหรับนำเข้า (ข้อมูลอาจมีอยู่ในระบบแล้ว)');
                        }
                    } else {
                        alert('ไฟล์ไม่ถูกต้องหรือไม่รองรับรูปแบบนี้ (กรุณาใช้ไฟล์ .json หรือ .csv)');
                    }
                }
            } catch(e) {
                alert('นำเข้าไฟล์ไม่สำเร็จ: ' + e.message);
            }
            event.target.value = ''; 
        };
        reader.readAsText(file, 'UTF-8');
    } catch(e) {
        alert('เกิดข้อผิดพลาดในการเปิดไฟล์: ' + e.message);
    }
}
