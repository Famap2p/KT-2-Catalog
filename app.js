const get = id => document.getElementById(id);
const form = get('add');
const catalog = get('products');
const tableStatus = get('status');
const filters = { category: '', search: '' };
const paging = { next: 0, end: 0 };
const server = 'https://dummyjson.com';
const stored = loadCollection();
let records = [];
let categories = [];
let operation = null;
let redo = null;
let detailVersion = 0;

function loadCollection() {
  try {
    const saved = JSON.parse(localStorage.getItem('bureau.products')) || {};
    return {
      drafts: Array.isArray(saved.drafts) ? saved.drafts : [],
      marked: Array.isArray(saved.marked) ? saved.marked : [],
    };
  } catch {
    return { drafts: [], marked: [] };
  }
}

function storeCollection() {
  try {
    localStorage.setItem('bureau.products', JSON.stringify(stored));
  } catch {
    get('add-status').textContent = 'Хранилище браузера недоступно';
  }
}

async function fetchJSON(url, options = {}) {
  const reply = await fetch(new URL(url, server), options);
  if (!reply.ok) throw new Error('HTTP ' + reply.status);
  return reply.json();
}

function productPath(skip) {
  if (filters.search) return '/products/search?' + new URLSearchParams({ q: filters.search });
  if (filters.category) return '/products/category/' + encodeURIComponent(filters.category);
  return '/products?' + new URLSearchParams({ limit: 10, skip });
}

function updateCategories(slugs) {
  categories = slugs;
  for (const slug of slugs) {
    const label = slug.replaceAll('-', ' ');
    get('category').add(new Option(label, slug));
    form.elements.category.add(new Option(label, slug));
  }
}

async function fillPage(skip = 0) {
  operation?.abort();
  const current = new AbortController();
  operation = current;
  const { signal } = current;
  const path = productPath(skip);
  tableStatus.textContent = 'Загрузка…';
  redo = null;
  get('retry').hidden = true;
  get('more').disabled = true;
  try {
    const newCategories = categories.length ? null : fetchJSON('/products/category-list', { signal });
    const [page, slugs] = await Promise.all([fetchJSON(path, { signal }), newCategories]);
    if (signal.aborted) return;
    if (slugs) updateCategories(slugs);
    records = skip ? records.concat(page.products) : page.products;
    paging.next = skip + page.products.length;
    paging.end = page.total;
  } catch (error) {
    if (signal.aborted) return;
    tableStatus.textContent = `Каталог не загрузился (${error.message})`;
    redo = () => fillPage(skip);
    get('retry').hidden = false;
  } finally {
    if (!signal.aborted) {
      operation = null;
      get('more').disabled = false;
      paint();
    }
  }
}

function matches(product) {
  return (!filters.category || product.category === filters.category) &&
    (!filters.search || product.title.toLowerCase().includes(filters.search.toLowerCase()));
}

function viewData() {
  const savedOnly = get('favorites').checked;
  const rows = savedOnly ? stored.marked.filter(matches) : stored.drafts.filter(matches).concat(records);
  const modes = { cheap: ['price', 1], dear: ['price', -1], low: ['rating', 1], high: ['rating', -1] };
  const sort = modes[get('order').value];
  if (!sort) return rows;
  const [field, direction] = sort;
  return rows.sort((a, b) => {
    if (a[field] == null) return b[field] == null ? 0 : 1;
    if (b[field] == null) return -1;
    return direction * (a[field] - b[field]);
  });
}

function createRow(product) {
  const row = document.createElement('tr');
  row.className = 'entry';
  row.dataset.id = product.id;
  row.tabIndex = 0;
  const label = row.insertCell();
  const labelGroup = document.createElement('span');
  labelGroup.className = 'item-name';
  if (product.thumbnail) {
    const img = document.createElement('img');
    img.src = product.thumbnail;
    img.alt = '';
    labelGroup.append(img);
  }
  const name = document.createElement('strong');
  name.textContent = product.title;
  labelGroup.append(name);
  label.append(labelGroup);
  row.insertCell().textContent = product.category;
  row.insertCell().textContent = '$' + product.price;
  row.insertCell().textContent = product.rating ?? '—';
  const button = document.createElement('button');
  button.dataset.favorite = 'toggle';
  const marked = stored.marked.some(saved => saved.id === product.id);
  button.setAttribute('aria-pressed', marked);
  button.textContent = marked ? 'Убрать' : 'В избранное';
  row.insertCell().append(button);
  return row;
}

function paint() {
  const shown = viewData();
  catalog.replaceChildren(...shown.map(createRow));
  if (!operation && !redo) tableStatus.textContent = shown.length ? `В таблице: ${shown.length}` : 'Ничего не найдено';
  get('more').hidden = Boolean(filters.search || filters.category || get('favorites').checked || paging.next >= paging.end);
}

function navigate(category, search) {
  Object.assign(filters, { category, search });
  records = [];
  paging.next = paging.end = 0;
  fillPage();
  paint();
}

async function showDetails(product) {
  const version = ++detailVersion;
  const dialog = get('details');
  const content = get('product-info');
  get('product-name').textContent = product.title;
  content.textContent = 'Загрузка…';
  if (!dialog.open) dialog.showModal();
  try {
    const item = product.local ? product : await fetchJSON('/products/' + product.id);
    if (detailVersion !== version) return;
    const paragraphs = [
      item.description,
      'Производитель: ' + (item.brand || '—'),
      'В наличии: ' + (item.stock ?? '—'),
      'Цена: $' + item.price,
      'Рейтинг: ' + (item.rating ?? '—'),
    ].map(value => {
      const paragraph = document.createElement('p');
      paragraph.textContent = value;
      return paragraph;
    });
    content.replaceChildren(...paragraphs);
  } catch {
    if (detailVersion !== version) return;
    const again = document.createElement('button');
    again.textContent = 'Повторить';
    again.addEventListener('click', () => showDetails(product));
    content.replaceChildren('Описание недоступно. ', again);
  }
}

function resetFilters() {
  get('search').reset();
  get('category').value = '';
  get('order').value = '';
  get('favorites').checked = false;
  navigate('', '');
}

function formValues() {
  const title = form.elements.title.value.trim();
  const price = form.elements.price.valueAsNumber;
  const description = form.elements.description.value.trim();
  const category = form.elements.category.value;
  const valid = {
    title: title.length >= 3 || 'Минимум 3 символа',
    price: Number.isFinite(price) && price > 0 || 'Укажите цену больше нуля',
    description: description.length >= 10 || 'Минимум 10 символов',
    category: categories.includes(category) || 'Выберите категорию',
  };
  for (const [field, result] of Object.entries(valid)) {
    form.querySelector(`[data-error="${field}"]`).textContent = result === true ? '' : result;
    form.elements[field].setAttribute('aria-invalid', result !== true);
  }
  return Object.values(valid).every(result => result === true) ? { title, price, description, category } : null;
}

async function submitProduct(event) {
  event.preventDefault();
  const button = form.querySelector('button');
  if (button.disabled) return;
  const item = formValues();
  if (!item) return;
  button.disabled = true;
  const label = button.textContent;
  button.textContent = 'Загрузка…';
  try {
    const confirmation = await fetchJSON('/products/add', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(item),
    });
    const localId = 'draft-' + crypto.randomUUID();
    stored.drafts.unshift({ ...confirmation, ...item, id: localId, local: true });
    get('add-status').textContent = `Добавлен товар «${item.title}»`;
    storeCollection();
    form.reset();
    get('entry').close();
    resetFilters();
  } catch (error) {
    const errorText = `Не сохранено (${error.message}). Повторите отправку.`;
    get('add-status').textContent = errorText;
    form.querySelector('[data-error="description"]').textContent = errorText;
  } finally {
    button.textContent = label;
    button.disabled = false;
  }
}

get('search').addEventListener('submit', event => {
  event.preventDefault();
  get('category').value = '';
  navigate('', get('query').value.trim());
});
get('query').addEventListener('input', () => { get('category').value = ''; });
get('category').addEventListener('change', event => {
  get('query').value = '';
  navigate(event.target.value, '');
});
get('order').addEventListener('change', paint);
get('favorites').addEventListener('change', paint);
get('reset').addEventListener('click', resetFilters);
get('retry').addEventListener('click', () => redo?.());
get('more').addEventListener('click', () => fillPage(paging.next));
get('open-add').addEventListener('click', () => get('entry').showModal());
form.addEventListener('submit', submitProduct);
catalog.addEventListener('click', event => {
  const row = event.target.closest('[data-id]');
  const product = row && viewData().find(item => String(item.id) === row.dataset.id);
  if (!product) return;
  if (event.target.closest('[data-favorite]')) {
    const match = stored.marked.findIndex(item => item.id === product.id);
    if (match >= 0) stored.marked.splice(match, 1);
    else stored.marked.push(product);
    storeCollection();
    paint();
  } else showDetails(product);
});
catalog.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.matches('[data-id]')) event.target.click();
});
get('details').addEventListener('close', () => { detailVersion++; });
for (const modal of [get('details'), get('entry')]) {
  modal.addEventListener('click', event => {
    if (event.target === modal) modal.close();
  });
}

fillPage();
