function categoryCard(category){
  return `<article class="cat-card" onclick="location.href='catalog.html?cat=${encodeURIComponent(category.name)}'">
    <img loading="lazy" decoding="async" src="${optimizeImageUrl(category.image || SITE_CONFIG.defaultCategoryImage, 420)}" onerror="this.src=SITE_CONFIG.defaultCategoryImage" alt="${category.name}">
    <div><h3>${category.name}</h3><span>View Details</span></div>
  </article>`;
}
function productCard(product, categoryName){
  const image = product.Image || fallbackImageSync(categoryName);
  const safeId = encodeURIComponent(product.ID);
  const safeCat = encodeURIComponent(categoryName);
  const href = `product.html?cat=${safeCat}&id=${safeId}`;
  return `<article class="product-card clickable-card" onclick="location.href='${href}'" tabindex="0" onkeydown="if(event.key==='Enter') location.href='${href}'">
    <img loading="lazy" decoding="async" src="${optimizeImageUrl(image, 620)}" onerror="this.src='${fallbackImageSync(categoryName)}'" alt="${product.Name}">
    <div class="product-pad">
      <h3>${product.Name}</h3>
      <p>${product.Description || 'Premium kids collection'}</p>
      <div class="price">₹${product.Price || ''}</div>
      <button onclick="event.stopPropagation(); location.href='${href}'">View Details</button>
    </div>
  </article>`;
}
async function initHome(){
  updateCartCount();
  const holder = document.getElementById('homeCategories');
  const render = categories => {
    holder.innerHTML = categories.length ? categories.map(categoryCard).join('') : `<div class="empty-card"><h2>No categories synced</h2><p>Add category rows in your Google Sheet tab named <b>Categories</b>. Headers must be <b>Name</b> and <b>Image</b>.</p></div>`;
  };
  const categories = await loadCategories(false);
  render(categories);
  refreshCategoriesInBackground(render);
  preloadCatalogData(8);
}
async function initCatalog(){
  updateCartCount();
  const categories = await loadCategories(false);
  preloadCatalogData(8);
  const params = new URLSearchParams(location.search);
  const categoryName = params.get('cat');
  if(!categoryName){
    const categoryGrid = document.getElementById('categoryGrid');
    const renderCategories = list => { categoryGrid.innerHTML = list.length ? list.map(categoryCard).join('') : `<div class="empty-card"><h2>No categories synced</h2><p>Add category rows in your Google Sheet tab named <b>Categories</b>. Headers: Name, Image.</p></div>`; };
    renderCategories(categories);
    refreshCategoriesInBackground(renderCategories);
    return;
  }
  document.getElementById('categorySection').classList.add('hidden');
  document.getElementById('productsSection').classList.remove('hidden');
  document.getElementById('catalogHeading').textContent = categoryName;
  document.getElementById('catalogText').textContent = 'Tap anywhere on an item card to view size, color and add to cart.';
  const grid = document.getElementById('productGrid');
  grid.innerHTML = '<div class="loading-card">Loading products from spreadsheet...</div>';
  const exists = categories.some(cat => sameName(cat.name, categoryName));
  if(!exists){
    grid.innerHTML = `<div class="empty-card"><h2>Category not found</h2><p>This category is not available in the <b>Categories</b> sheet now.</p><a class="btn primary" href="catalog.html">Back to categories</a></div>`;
    return;
  }
  const realCategory = categories.find(cat => sameName(cat.name, categoryName));
  const activeCategoryName = realCategory ? realCategory.name : categoryName;
  const products = await loadCategoryProducts(activeCategoryName);
  if(!products.length){
    grid.innerHTML = `<div class="empty-card"><h2>No items found</h2><p>Add products in the Google Sheet tab named <b>${categoryName}</b>. Columns: ID, Name, Price, Image, Sizes, Colors, Description.</p></div>`;
    return;
  }
  grid.innerHTML = products.map(product => productCard(product, activeCategoryName)).join('');
  refreshCategoryProductsInBackground(activeCategoryName, fresh => {
    grid.innerHTML = fresh.length ? fresh.map(product => productCard(product, activeCategoryName)).join('') : grid.innerHTML;
  });
}
async function initProduct(){
  updateCartCount();
  const params = new URLSearchParams(location.search);
  const categoryName = params.get('cat') || 'Girls Wear';
  const productId = params.get('id') || '';
  const holder = document.getElementById('productDetail');
  holder.innerHTML = '<div class="loading-card">Loading product from spreadsheet...</div>';
  await loadCategories();
  const product = await findProduct(categoryName, productId);
  if(!product){
    holder.innerHTML = `<div class="empty-card"><h2>Product not found</h2><p>Please check the product ID in your spreadsheet.</p></div>`;
    return;
  }
  const image = product.Image || fallbackImageSync(categoryName);
  const sizes = splitOptions(product.Sizes || 'Standard');
  const colors = splitOptions(product.Colors || 'Default');
  holder.innerHTML = `<div class="detail-image"><img loading="lazy" decoding="async" src="${optimizeImageUrl(image, 620)}" onerror="this.src='${fallbackImageSync(categoryName)}'" alt="${product.Name}"></div>
    <div class="detail-info">
      <p class="tag">${categoryName}</p>
      <h1>${product.Name}</h1>
      <div class="detail-price">₹${product.Price || ''}</div>
      <p class="muted">${product.Description || 'Premium collection from mi&mo kids.'}</p>
      <div class="option-block"><b>1. Select size</b><div id="sizeOptions" class="chips">${sizes.map((s,i)=>`<button class="chip ${i===0?'active':''}" onclick="activateChip(this)">${s}</button>`).join('')}</div></div>
      <div class="option-block"><b>2. Select color</b><div id="colorOptions" class="chips">${colors.map((c,i)=>`<button class="chip ${i===0?'active':''}" onclick="activateChip(this)">${c}</button>`).join('')}</div></div>
      <div class="option-block"><b>3. Quantity</b><div class="qty"><button onclick="changeQty(-1)">−</button><span id="qty">1</span><button onclick="changeQty(1)">+</button></div></div>
      <button class="btn primary full" onclick='handleAddToCart(${JSON.stringify(product).replace(/'/g,"&#39;")}, "${categoryName}", "${image}")'>Add to Cart</button>
    </div>`;
}
function splitOptions(value){ return String(value).split(',').map(x => x.trim()).filter(Boolean); }
function activateChip(button){
  button.parentElement.querySelectorAll('.chip').forEach(chip => chip.classList.remove('active'));
  button.classList.add('active');
}
function changeQty(amount){
  const qty = document.getElementById('qty');
  qty.textContent = Math.max(1, Number(qty.textContent || 1) + amount);
}
function handleAddToCart(product, categoryName, image){
  addCartItem(product, {
    category: categoryName,
    image,
    size: document.querySelector('#sizeOptions .active')?.textContent || 'Standard',
    color: document.querySelector('#colorOptions .active')?.textContent || 'Default',
    qty: document.getElementById('qty')?.textContent || 1
  });
}
function initCartPage(){
  renderCartItems();
}
function renderCartItems(){
  const cart = getCart();
  updateCartCount(cart);
  const holder = document.getElementById('cartItems');
  const totalEl = document.getElementById('cartTotal');
  if(!holder || !totalEl) return;
  let total = 0;
  if(!cart.length){
    holder.innerHTML = '<div class="empty-card"><h2>Your cart is empty</h2><p>Open catalog and add products.</p><a class="btn primary" href="catalog.html">Open Catalog</a></div>';
    totalEl.textContent = '0';
    return;
  }
  holder.innerHTML = cart.map((item,index)=>{
    const key = cartItemKey(item);
    const safeKey = key.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const qty = Math.max(1, Number(item.qty || 1));
    const lineTotal = Number(item.price || 0) * qty;
    total += lineTotal;
    return `<article class="cart-item">
      <img loading="lazy" decoding="async" src="${optimizeImageUrl(item.image || SITE_CONFIG.defaultCategoryImage, 420)}" onerror="this.src=SITE_CONFIG.defaultCategoryImage" alt="${item.name}">
      <div><h3>${index+1}. ${item.name}</h3><p>${item.category}</p><p>Size: <b>${item.size}</b> · Color: <b>${item.color}</b></p><p>Qty: <button class="mini-qty" onclick="changeCartQty('${safeKey}', -1)">−</button> <b>${qty}</b> <button class="mini-qty" onclick="changeCartQty('${safeKey}', 1)">+</button> · ₹${lineTotal}</p></div>
      <button onclick="removeCartItem('${safeKey}')">Remove</button>
    </article>`;
  }).join('');
  totalEl.textContent = total;
}
