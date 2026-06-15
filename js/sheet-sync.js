/* mi&mo kids sync - instant cache + background refresh
   Design untouched. Only data loading/sync + image loading improved.
*/
'use strict';

let categoryCache = null;
const productCacheByCategory = {};
const productCacheByKey = {};
const FAST_CACHE_MS = 24 * 60 * 60 * 1000; // show last data instantly, then refresh quietly
const REFRESH_GAP_MS = 12000; // avoid repeating same refresh too many times
const refreshMarks = {};

function cleanKey(value){ return String(value || '').toLowerCase().trim().replace(/[^a-z0-9]/g, ''); }
function cleanText(value){ return String(value || '').trim(); }
function sameName(a,b){ return cleanText(a).toLowerCase() === cleanText(b).toLowerCase(); }
function readCell(cell){ if(!cell) return ''; const value = cell.v ?? cell.f ?? ''; return cleanText(value); }
function normalizePrice(value){ return cleanText(value).replace(/^₹\s*/,''); }
function uniqueByName(list){ const seen = new Set(); return list.filter(item => { const k = cleanKey(item && item.name); if(!k || seen.has(k)) return false; seen.add(k); return true; }); }
function backendUrl(){ return (SITE_CONFIG.scriptUrl || (window.ADMIN_CONFIG && window.ADMIN_CONFIG.scriptUrl) || '').trim(); }
function cacheKey(name){ return 'mimo_fast_' + name; }
function now(){ return Date.now(); }
function readAnyCache(name){
  try{ const raw = localStorage.getItem(cacheKey(name)); if(!raw) return null; const pack = JSON.parse(raw); return pack && pack.data ? pack.data : null; }catch(e){ return null; }
}
function readFastCache(name){
  try{
    const raw = localStorage.getItem(cacheKey(name));
    if(!raw) return null;
    const pack = JSON.parse(raw);
    if(!pack || !pack.time || now() - pack.time > FAST_CACHE_MS) return null;
    return pack.data || null;
  }catch(e){ return null; }
}
function writeFastCache(name, data){
  try{ localStorage.setItem(cacheKey(name), JSON.stringify({time: now(), data})); }catch(e){}
}
function isSameData(a,b){ try{return JSON.stringify(a) === JSON.stringify(b)}catch(e){return false} }
function canRefresh(name){ const t = refreshMarks[name] || 0; if(now() - t < REFRESH_GAP_MS) return false; refreshMarks[name] = now(); return true; }
function optimizeImageUrl(url, size = 520){
  url = cleanText(url);
  if(!url) return url;
  if(url.includes('drive.google.com/thumbnail')) return url.replace(/([?&]sz=)w\d+/,'$1w'+size);
  if(url.includes('googleusercontent.com') || url.includes('ggpht.com')) return url.replace(/=w\d+(-h\d+)?/,'=w'+size);
  return url;
}
function preloadImage(url){ if(!url) return; try{ const img = new Image(); img.decoding = 'async'; img.src = optimizeImageUrl(url, 420); }catch(e){} }

function jsonpBackend(params, timeoutMs = 7000){
  const url = backendUrl();
  if(!url) return Promise.resolve(null);
  return new Promise(resolve => {
    const callbackName = `mimoBackendCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement('script');
    const timeout = setTimeout(() => { cleanup(); resolve(null); }, timeoutMs);
    function cleanup(){ clearTimeout(timeout); try{ delete window[callbackName]; }catch(e){ window[callbackName] = undefined; } if(script.parentNode) script.parentNode.removeChild(script); }
    window[callbackName] = data => { cleanup(); resolve(data && data.ok ? data : null); };
    script.onerror = () => { cleanup(); resolve(null); };
    const query = new URLSearchParams({...params, callback: callbackName, cache: Date.now()});
    script.src = `${url}?${query.toString()}`;
    document.body.appendChild(script);
  });
}

function normalizeCategories(data){
  return uniqueByName((data.categories || []).map(c => ({
    name: cleanText(c.name),
    sheet: cleanText(c.name),
    image: optimizeImageUrl(cleanText(c.image || SITE_CONFIG.defaultCategoryImage), 420)
  })));
}
function normalizeProducts(list, forcedCategory){
  return (list || []).map((p, i) => {
    const category = cleanText(forcedCategory || p.category || p.Category || '');
    const name = cleanText(p.name || p.Name || p.productName || '');
    if(!category || !name) return null;
    return {
      ID: cleanText(p.id || p.ID || `item-${i + 1}`),
      Category: category,
      Name: name,
      Price: normalizePrice(p.price || p.Price || ''),
      Image: optimizeImageUrl(cleanText(p.image || p.Image || ''), 620),
      Sizes: cleanText(p.sizes || p.Sizes || 'Standard'),
      Colors: cleanText(p.colors || p.Colors || 'Default'),
      Description: cleanText(p.description || p.Description || 'Premium collection from mi&mo kids.')
    };
  }).filter(Boolean);
}

function loadSheetTable(sheetName){
  return new Promise((resolve) => {
    const callbackName = `mimoSheetCallback_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    const script = document.createElement('script');
    const timeout = setTimeout(() => { cleanup(); resolve(null); }, 9000);
    function cleanup(){ clearTimeout(timeout); try { delete window[callbackName]; } catch(e){ window[callbackName] = undefined; } if(script.parentNode) script.parentNode.removeChild(script); }
    window[callbackName] = response => { cleanup(); resolve(response && response.table ? response.table : null); };
    script.onerror = () => { cleanup(); resolve(null); };
    script.src = `https://docs.google.com/spreadsheets/d/${SITE_CONFIG.sheetId}/gviz/tq?sheet=${encodeURIComponent(sheetName)}&headers=1&tqx=responseHandler:${callbackName};out:json&cache=${Date.now()}`;
    document.body.appendChild(script);
  });
}
function tableToObjects(table){
  if(!table || !table.rows) return [];
  let headers = (table.cols || []).map(col => cleanKey(col.label || col.id));
  let rows = table.rows || [];
  const genericHeaders = headers.every(h => !h || /^[a-z]$/.test(h));
  if(genericHeaders && rows.length){ headers = (rows[0].c || []).map(cell => cleanKey(readCell(cell))); rows = rows.slice(1); }
  return rows.map(row => { const obj = {}; headers.forEach((header, i) => { if(header) obj[header] = readCell(row.c && row.c[i]); }); return obj; });
}
async function loadCategoriesFromSheets(){
  const catRows = tableToObjects(await loadSheetTable('Categories'));
  return uniqueByName(catRows.map(row => {
    const name = row.name || row.category || row.categoryname || row.sheet || '';
    if(!cleanText(name)) return null;
    return { name: cleanText(name), sheet: cleanText(name), image: optimizeImageUrl(cleanText(row.image || row.imageurl || row.imgurl || row.photo || SITE_CONFIG.defaultCategoryImage), 420) };
  }).filter(Boolean));
}
async function loadProductsFromSheet(categoryName){
  const rows = tableToObjects(await loadSheetTable(categoryName));
  return rows.map((data, index) => {
    const name = data.name || data.productname || data.item || '';
    if(!cleanText(name)) return null;
    return { ID: cleanText(data.id || data.productid || `${cleanKey(categoryName)}-${index + 1}`), Category: categoryName, Name: cleanText(name), Price: normalizePrice(data.price || data.rate || data.amount || ''), Image: optimizeImageUrl(cleanText(data.image || data.imageurl || data.imgurl || data.photo || ''), 620), Sizes: cleanText(data.sizes || data.size || 'Standard'), Colors: cleanText(data.colors || data.options || data.color || 'Default'), Description: cleanText(data.description || data.desc || 'Premium collection from mi&mo kids.') };
  }).filter(Boolean);
}

async function fetchCategoriesFresh(){
  let data = await jsonpBackend({action:'categories'});
  let categories = data ? normalizeCategories(data) : [];
  if(!categories.length) categories = await loadCategoriesFromSheets();
  categoryCache = categories;
  writeFastCache('categories', categories);
  return categories;
}
async function loadCategories(forceRefresh = false){
  if(forceRefresh) return fetchCategoriesFresh();
  if(categoryCache) return categoryCache;
  const cached = readFastCache('categories') || readAnyCache('categories');
  if(cached){ categoryCache = cached; refreshCategoriesInBackground(); return cached; }
  return fetchCategoriesFresh();
}
function refreshCategoriesInBackground(onFresh){
  if(!canRefresh('categories')) return;
  const before = categoryCache || readAnyCache('categories') || [];
  fetchCategoriesFresh().then(fresh => { if(onFresh && fresh && !isSameData(before, fresh)) onFresh(fresh); }).catch(()=>{});
}
async function fetchCategoryProductsFresh(categoryName){
  const key = cleanKey(categoryName);
  let data = await jsonpBackend({action:'categoryProducts', category: categoryName});
  let products = data ? normalizeProducts(data.products, categoryName) : [];
  if(!products.length) products = await loadProductsFromSheet(categoryName);
  productCacheByCategory[key] = products;
  writeFastCache('products_' + key, products);
  products.forEach(p => productCacheByKey[`${key}_${cleanText(p.ID)}`] = p);
  return products;
}
async function loadCategoryProducts(categoryName, forceRefresh = false){
  const key = cleanKey(categoryName);
  if(forceRefresh) return fetchCategoryProductsFresh(categoryName);
  if(productCacheByCategory[key]) return productCacheByCategory[key];
  const cached = readFastCache('products_' + key) || readAnyCache('products_' + key);
  if(cached){ productCacheByCategory[key] = cached; cached.forEach(p => productCacheByKey[`${key}_${cleanText(p.ID)}`] = p); refreshCategoryProductsInBackground(categoryName); return cached; }
  return fetchCategoryProductsFresh(categoryName);
}
function refreshCategoryProductsInBackground(categoryName, onFresh){
  const key = cleanKey(categoryName);
  if(!canRefresh('products_' + key)) return;
  const before = productCacheByCategory[key] || readAnyCache('products_' + key) || [];
  fetchCategoryProductsFresh(categoryName).then(fresh => { if(onFresh && fresh && !isSameData(before, fresh)) onFresh(fresh); }).catch(()=>{});
}
function preloadCatalogData(limit = 6){
  loadCategories(false).then(categories => {
    (categories || []).slice(0, limit).forEach(cat => preloadImage(cat.image));
    const run = () => (categories || []).slice(0, limit).forEach((cat, i) => setTimeout(() => loadCategoryProducts(cat.name).catch(()=>{}), 450 + (i * 350)));
    if('requestIdleCallback' in window) requestIdleCallback(run, {timeout: 2500}); else setTimeout(run, 900);
  }).catch(()=>{});
}
async function findProduct(categoryName, productId){
  const categoryKey = cleanKey(categoryName);
  const productKey = `${categoryKey}_${cleanText(productId)}`;
  if(productCacheByKey[productKey]) return productCacheByKey[productKey];
  const cached = readAnyCache('products_' + categoryKey) || [];
  const cachedProduct = cached.find(product => cleanText(product.ID) === cleanText(productId));
  if(cachedProduct){ productCacheByKey[productKey] = cachedProduct; refreshCategoryProductsInBackground(categoryName); return cachedProduct; }
  const data = await jsonpBackend({action:'product', category: categoryName, id: productId});
  if(data && data.product){
    const p = normalizeProducts([data.product], categoryName)[0];
    if(p){ productCacheByKey[productKey] = p; return p; }
  }
  const products = await loadCategoryProducts(categoryName);
  return products.find(product => cleanText(product.ID) === cleanText(productId));
}
async function fallbackImage(categoryName){ const categories = await loadCategories(); const category = categories.find(cat => sameName(cat.name, categoryName)) || categories[0]; return (category && category.image) || SITE_CONFIG.defaultCategoryImage; }
function fallbackImageSync(categoryName){ const categories = categoryCache || readAnyCache('categories') || []; const category = categories.find(cat => sameName(cat.name, categoryName)) || categories[0]; return (category && category.image) || SITE_CONFIG.defaultCategoryImage; }
