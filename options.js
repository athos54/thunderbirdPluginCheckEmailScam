const $ = id => document.getElementById(id);
const fallback = ['gpt-6.3-astra','gpt-6.2-sol','gpt-6.1-terra','gpt-6-luna','gpt-4.1','gpt-4.1-mini',DEFAULT_CONFIG.model,DEFAULT_CONFIG.translateModel];
let catalog = fallback;
let savedKey = '';
let revision = 0;

function notify(message, error = false) {
  const output = document.querySelector('output');
  output.style.color = error ? '#ab2834' : '';
  output.textContent = message;
}

function picker(id, title) {
  const root = $(id);
  root.innerHTML = '<label></label><button type="button" class="choice"></button><div hidden><input type="search" placeholder="Buscar modelo…"><select size="7"></select><small></small></div>';
  const [label, button, panel, search, list, hint] = root.querySelectorAll('*');
  label.textContent = title;
  label.htmlFor = button.id = id + 'Choice';
  button.setAttribute('aria-controls', panel.id = id + 'Panel');
  search.setAttribute('aria-label', 'Buscar · ' + title);
  list.setAttribute('aria-label', title);
  function close() {
    panel.hidden = true;
    button.setAttribute('aria-expanded','false');
  }
  function render() {
    const term = search.value.toLowerCase().trim();
    const groups = new Map();
    for (const name of new Set([...catalog, button.value])) {
      if (!name || !name.toLowerCase().includes(term)) continue;
      const title = name === button.value && !catalog.includes(name) ? 'Fuera del catálogo' :
        /-\d{4}-\d\d-\d\d$/.test(name) ? 'Versiones con fecha' : 'Modelos';
      if (!groups.has(title)) groups.set(title, Object.assign(document.createElement('optgroup'), {label:title}));
      groups.get(title).append(new Option(name,name));
    }
    list.replaceChildren(...['Modelos','Versiones con fecha','Fuera del catálogo'].map(k => groups.get(k)).filter(Boolean));
    list.value = button.value;
    if (list.selectedIndex < 0 && list.length) list.selectedIndex = 0;
    list.hidden = !list.length;
    hint.textContent = list.length ? '' : 'Sin coincidencias';
  }
  function set(value) {
    button.textContent = button.value = value;
    close();
  }
  button.onclick = () => {
    if (!panel.hidden) return close();
    panel.hidden = false;
    button.setAttribute('aria-expanded','true');
    search.value = '';
    render();
    search.focus();
  };
  search.oninput = render;
  function choose() {
    if (list.value) { set(list.value); button.focus(); }
  }
  list.onclick = e => { if (e.target.tagName === 'OPTION') choose(); };
  panel.onkeydown = e => {
    if (e.key === 'Escape') { close(); button.focus(); }
    else if (e.key === 'Enter') choose();
    else if (e.key === 'ArrowDown' && e.target === search) list.focus();
    else return;
    e.preventDefault();
  };
  document.addEventListener('click', e => { if (!root.contains(e.target)) close(); });
  root.onfocusout = e => { if (e.relatedTarget && !root.contains(e.relatedTarget)) close(); };
  return {set, render, get value(){return button.value;}};
}

const analysis = picker('model','Modelo de análisis');
const translation = picker('translateModel','Modelo de traducción');
for (const tab of document.querySelectorAll('nav button')) {
  tab.onclick = () => {
    for (const other of document.querySelectorAll('nav button')) {
      other.setAttribute('aria-pressed',String(tab === other));
      $(other.getAttribute('aria-controls')).hidden = tab !== other;
    }
  };
}

function display(cache) {
  catalog = cache?.models || fallback;
  $('source').textContent = cache ? catalog.length + ' modelos · ' + new Date(cache.time).toLocaleString('es-ES') : 'Lista orientativa sin verificar';
  analysis.render();
  translation.render();
}

async function refresh(auto = false) {
  const apiKey = $('apiKey').value.trim();
  if (!apiKey.startsWith('sk-')) return notify('Introduce una clave sk- en General.',true);
  const request = ++revision;
  $('source').textContent = 'Consultando OpenAI…';
  try {
    const result = await browser.runtime.sendMessage({action:'getModels',apiKey});
    if (request !== revision) return;
    if (!result?.models?.length) throw Error(result?.error || 'No se encontraron modelos de texto.');
    const cache = {models:result.models,time:Date.now()};
    display(cache);
    if (apiKey === savedKey) await browser.storage.local.set({catalogCache:cache});
    if (!auto) notify('Conexión verificada. Catálogo actualizado.');
  } catch (error) {
    if (request !== revision) return;
    $('source').textContent = 'Se mantiene la lista anterior.';
    notify(error.message,true);
  }
}
$('check').onclick = $('refresh').onclick = () => refresh();
$('toggle').onclick = () => {
  const show = $('apiKey').type === 'password';
  $('apiKey').type = show ? 'text' : 'password';
  $('toggle').textContent = show ? 'Ocultar' : 'Mostrar';
};
$('apiKey').oninput = () => { revision++; display(); notify(''); };

const form = document.querySelector('form');
form.onsubmit = async e => {
  e.preventDefault();
  const apiKey = $('apiKey').value.trim();
  const prompt = $('prompt').value.trim(), translatePrompt = $('translatePrompt').value.trim();
  if (apiKey && !apiKey.startsWith('sk-')) return notify('La clave debe empezar por sk-.',true);
  if (!prompt || !translatePrompt) return notify('Completa ambas instrucciones.',true);
  const changed = savedKey !== apiKey;
  try {
    await browser.storage.local.set({apiKey, prompt, translatePrompt, model:analysis.value,
      translateModel:translation.value, ...(changed ? {catalogCache:null} : {})});
    savedKey = apiKey;
    notify('Configuración guardada.');
    if (changed && apiKey) refresh(true);
  } catch { notify('No se pudo guardar la configuración.',true); }
};
$('reset').onclick = async () => {
  if (!confirm('¿Restaurar las instrucciones y los modelos y borrar la clave API?')) return;
  revision++;
  try {
    await browser.storage.local.set({...DEFAULT_CONFIG,catalogCache:null});
    location.reload();
  } catch { notify('No se pudo restaurar la configuración.',true); }
};
form.inert = true;
browser.storage.local.get({...DEFAULT_CONFIG,catalogCache:null}).then(config => {
  savedKey = $('apiKey').value = config.apiKey;
  for (const id of ['prompt','translatePrompt']) $(id).value = config[id] || DEFAULT_CONFIG[id];
  analysis.set(config.model || DEFAULT_CONFIG.model);
  translation.set(config.translateModel || DEFAULT_CONFIG.translateModel);
  display(config.catalogCache);
  form.inert = false;
  if (savedKey && Date.now() - (config.catalogCache?.time || 0) >= 86400000) refresh(true);
}).catch(() => notify('No se pudo leer la configuración.',true));
