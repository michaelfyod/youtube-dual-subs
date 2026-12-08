const DEFAULTS = {
  enabled: true,
  primary: 'es',
  secondary: 'en',
  showSecondary: true,
  blurSecondary: false,
  fontSize: 24,
  delay: 0
};

const delayValue = document.getElementById('delayValue');
const showDelay = (v) => { delayValue.textContent = Number(v).toFixed(1) + ' s'; };

const LANGS = {
  es: 'Spanish', en: 'English', ru: 'Russian', fr: 'French', de: 'German',
  it: 'Italian', pt: 'Portuguese', ja: 'Japanese', ko: 'Korean', zh: 'Chinese',
  uk: 'Ukrainian', pl: 'Polish', tr: 'Turkish'
};

for (const id of ['primary', 'secondary']) {
  const sel = document.getElementById(id);
  for (const [code, name] of Object.entries(LANGS)) sel.add(new Option(name, code));
}

chrome.storage.sync.get(DEFAULTS, (s) => {
  for (const [key, val] of Object.entries(s)) {
    const el = document.getElementById(key);
    if (!el) continue;
    if (el.type === 'checkbox') el.checked = val; else el.value = val;
  }
  showDelay(s.delay);
});

for (const key of Object.keys(DEFAULTS)) {
  const el = document.getElementById(key);
  el.addEventListener('input', () => {
    const val = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
    if (key === 'delay') showDelay(val);
    chrome.storage.sync.set({ [key]: val });
  });
}
