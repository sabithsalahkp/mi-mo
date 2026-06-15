/* Clean cart system - one storage key, one count, stable remove */
const CART_KEY = 'mimo_cart_final_v1';
const LEGACY_CART_KEYS = ['mimo_kids_saved_cart_v3','mimo_kids_saved_cart_v2','mimo_kids_saved_cart','cart'];

function cartText(value, fallback = ''){
  return String(value ?? fallback).trim();
}
function cartNumber(value, fallback = 0){
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function cartItemKey(item){
  return [item.category, item.id, item.name, item.size, item.color]
    .map(v => cartText(v).toLowerCase())
    .join('||');
}
function normalizeCart(rawItems){
  const merged = new Map();
  (Array.isArray(rawItems) ? rawItems : []).forEach(raw => {
    if(!raw) return;
    const item = {
      id: cartText(raw.id || raw.ID || raw.Id || raw.productId || raw.name || raw.Name, 'item'),
      name: cartText(raw.name || raw.Name, 'Product'),
      category: cartText(raw.category || raw.Category, ''),
      price: cartNumber(raw.price || raw.Price, 0),
      image: cartText(raw.image || raw.Image || ''),
      size: cartText(raw.size || raw.Size, 'Standard'),
      color: cartText(raw.color || raw.Color, 'Default'),
      qty: Math.max(1, Math.floor(cartNumber(raw.qty || raw.quantity || raw.Qty, 1)))
    };
    const key = cartItemKey(item);
    if(merged.has(key)){
      const old = merged.get(key);
      old.qty += item.qty;
      if(!old.image && item.image) old.image = item.image;
      if(!old.price && item.price) old.price = item.price;
    }else{
      item.key = key;
      merged.set(key, item);
    }
  });
  return Array.from(merged.values());
}
function migrateOldCartOnce(){
  if(localStorage.getItem(CART_KEY) !== null) return;
  for(const key of LEGACY_CART_KEYS){
    try{
      const saved = localStorage.getItem(key);
      if(!saved) continue;
      const cart = normalizeCart(JSON.parse(saved));
      localStorage.setItem(CART_KEY, JSON.stringify(cart));
      break;
    }catch(e){}
  }
}
function clearLegacyCartKeys(){
  LEGACY_CART_KEYS.forEach(key => {
    try{ localStorage.removeItem(key); }catch(e){}
  });
}
function getCart(){
  migrateOldCartOnce();
  let cart = [];
  try{
    cart = normalizeCart(JSON.parse(localStorage.getItem(CART_KEY) || '[]'));
  }catch(e){
    cart = [];
  }
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  clearLegacyCartKeys();
  return cart;
}
function saveCart(items){
  const cart = normalizeCart(items);
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  clearLegacyCartKeys();
  updateCartCount(cart);
  return cart;
}
function getCartQuantity(cart = getCart()){
  return cart.reduce((sum, item) => sum + Math.max(1, Math.floor(cartNumber(item.qty, 1))), 0);
}
function updateCartCount(cart = getCart()){
  const count = getCartQuantity(cart);
  document.querySelectorAll('#cartCount,#floatCartCount').forEach(el => {
    el.textContent = String(count);
    el.setAttribute('aria-label', `${count} items in cart`);
  });
}
function addCartItem(product, selected){
  const item = {
    id: cartText(product.ID || product.Id || product.id || product.Name || product.name, 'item'),
    name: cartText(product.Name || product.name, 'Product'),
    category: cartText(selected.category || product.Category || product.category, ''),
    price: cartNumber(product.Price || product.price, 0),
    image: cartText(product.Image || product.image || selected.image || ''),
    size: cartText(selected.size, 'Standard'),
    color: cartText(selected.color, 'Default'),
    qty: Math.max(1, Math.floor(cartNumber(selected.qty, 1)))
  };
  const cart = getCart();
  const key = cartItemKey(item);
  const existing = cart.find(x => cartItemKey(x) === key);
  if(existing){
    existing.qty += item.qty;
  }else{
    item.key = key;
    cart.push(item);
  }
  saveCart(cart);
  showSoftToast('Added to cart');
}
function removeCartItem(keyOrIndex){
  const cart = getCart();
  let next;
  if(typeof keyOrIndex === 'number'){
    next = cart.filter((_, index) => index !== keyOrIndex);
  }else{
    next = cart.filter(item => cartItemKey(item) !== String(keyOrIndex));
  }
  saveCart(next);
  renderCartItems();
}
function changeCartQty(key, amount){
  const cart = getCart();
  const item = cart.find(x => cartItemKey(x) === String(key));
  if(!item) return;
  item.qty = Math.max(1, Math.floor(cartNumber(item.qty, 1) + amount));
  saveCart(cart);
  renderCartItems();
}
function openOrderModal(){
  const cart = getCart();
  if(!cart.length){ showSoftToast('Cart is empty'); return; }
  const modal = document.getElementById('orderModal');
  if(modal){
    modal.classList.remove('hidden');
    setTimeout(()=>document.getElementById('customerName')?.focus(), 80);
  }
}
function closeOrderModal(){ document.getElementById('orderModal')?.classList.add('hidden'); }
function placeOrder(){ openOrderModal(); }
function confirmOrderToWhatsApp(){
  const cart = getCart();
  if(!cart.length){ showSoftToast('Cart is empty'); closeOrderModal(); return; }
  const customerName = document.getElementById('customerName')?.value.trim() || '';
  const customerPhone = document.getElementById('customerPhone')?.value.trim() || '';
  const customerAddress = document.getElementById('customerAddress')?.value.trim() || '';
  if(!customerName || !customerPhone || !customerAddress){ showSoftToast('Add name, phone and address'); return; }
  let total = 0;
  let message = `Hello ${SITE_CONFIG.shopName}, I want to place an order.\n\n`;
  message += `Customer Name: ${customerName}\nPhone: ${customerPhone}\nAddress: ${customerAddress}\n\nOrder Items:\n\n`;
  cart.forEach((item, index)=>{
    const qty = Math.max(1, cartNumber(item.qty, 1));
    const lineTotal = cartNumber(item.price, 0) * qty;
    total += lineTotal;
    message += `${index+1}. ${item.name}\nCategory: ${item.category}\nSize: ${item.size}\nColor: ${item.color}\nQty: ${qty}\nPrice: ₹${lineTotal}\n\n`;
  });
  message += `Total: ₹${total}\n\nPlease confirm availability.`;
  closeOrderModal();
  window.open(`https://wa.me/${SITE_CONFIG.whatsappNumber}?text=${encodeURIComponent(message)}`, '_blank');
}
function showSoftToast(text){
  const toast = document.getElementById('toast');
  if(!toast) return;
  toast.textContent = text;
  toast.classList.add('show');
  setTimeout(()=>toast.classList.remove('show'), 1200);
}
function refreshCartEverywhere(){
  updateCartCount();
  if(document.getElementById('cartItems')) renderCartItems();
}
window.addEventListener('pageshow', refreshCartEverywhere);
window.addEventListener('storage', refreshCartEverywhere);
document.addEventListener('visibilitychange', () => { if(!document.hidden) refreshCartEverywhere(); });
if(document.readyState === 'loading'){
  document.addEventListener('DOMContentLoaded', refreshCartEverywhere);
}else{
  refreshCartEverywhere();
}

function initMobileMenu(){
  const header = document.querySelector('.header');
  const button = document.querySelector('.menu-toggle');
  const nav = document.querySelector('.nav');
  if(!header || !button || !nav) return;
  button.addEventListener('click', () => {
    const isOpen = header.classList.toggle('menu-open');
    button.setAttribute('aria-expanded', String(isOpen));
  });
  nav.querySelectorAll('a').forEach(link => {
    link.addEventListener('click', () => {
      header.classList.remove('menu-open');
      button.setAttribute('aria-expanded', 'false');
    });
  });
  document.addEventListener('click', (event) => {
    if(!header.contains(event.target)){
      header.classList.remove('menu-open');
      button.setAttribute('aria-expanded', 'false');
    }
  });
}
initMobileMenu();
