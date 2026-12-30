const sides = ['top', 'right', 'bottom', 'left'];
const autoTags = new Set(['pdfa-2a', 'pdfa-3a', 'pdfua-1']);
const templates = {
  headerTemplate: '<div style="font-size: 9pt"><span class="title"></span></div>',
  footerTemplate: '<div style="font-size: 9pt; width: 100%; text-align: center">Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>',
};

function fileDescriptor(file, type) {
  const name = file.name;
  if (type === 'fonts') {
    return { file, family: name.replace(/\.[^.]+$/, ''), weight: /bold/i.test(name) ? 700 : 400,
      style: /italic|oblique/i.test(name) ? 'italic' : 'normal' };
  }
  if (type === 'images') return { file, name };
  const mimeType = /\.xml$/i.test(name) ? 'text/xml' : file.type || 'application/octet-stream';
  return { file, name, mimeType, description: '', relationship: 'data' };
}

function fileRow(entry, remove) {
  const row = document.createElement('div');
  row.className = 'file-row';
  const title = document.createElement('strong');
  title.textContent = entry.file?.name || entry.name || entry.family;
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Remove';
  button.onclick = remove;
  row.append(title, button);

  function field(key, label, values) {
    const wrap = document.createElement('label');
    wrap.textContent = label;
    const control = document.createElement(values ? 'select' : 'input');
    if (values) {
      for (const value of values) control.add(new Option(value, String(value).toLowerCase()));
    }
    control.value = entry[key];
    control.required = key !== 'description';
    control.oninput = () => { entry[key] = control.value.trim(); };
    wrap.append(control);
    row.append(wrap);
  }
  if ('relationship' in entry) {
    field('name', 'Embedded name');
    field('relationship', 'Relationship', ['Data', 'Source', 'Alternative', 'Supplement', 'Unspecified']);
    field('mimeType', 'MIME type');
    field('description', 'Description');
  } else if ('family' in entry) {
    field('family', 'Font family');
    field('weight', 'Weight', [100, 200, 300, 400, 500, 600, 700, 800, 900]);
    field('style', 'Style', ['Normal', 'Italic']);
  }
  return row;
}

export function setupPdfSettings(onApply) {
  const dialog = document.querySelector('#pdf-settings');
  const form = dialog.querySelector('form');
  const fields = form.elements;
  const slider = form.querySelector('#scale-slider');
  slider.addEventListener('input', () => { fields.scale.value = slider.value; });
  fields.scale.addEventListener('input', () => {
    if (fields.scale.validity.valid) slider.value = fields.scale.value;
  });
  const trigger = document.querySelector('#setup-btn');
  const error = document.querySelector('#settings-error');
  const tabs = [...form.querySelectorAll('.settings-nav button')];
  const groups = [...form.querySelectorAll('.file-group')];
  const quick = {
    size: document.querySelector('#opt-page-size'),
    orientation: document.querySelector('#opt-orientation'),
    margin: document.querySelector('#opt-margin'),
    width: document.querySelector('#opt-custom-w'),
    height: document.querySelector('#opt-custom-h'),
  };
  for (const key of ['size', 'orientation', 'margin']) {
    for (const option of quick[key].options) {
      fields[key].add(new Option(option.text + (option.title ? ' ' + option.title : ''), option.value));
    }
  }
  let applied = {};
  let pendingFiles;
  let manualTags;
  let opening;
  let lastMargin = 'auto';

  function setError(message = '') {
    error.hidden = !message;
    error.textContent = message;
  }

  function activate(id) {
    for (const tab of tabs) {
      const target = tab.getAttribute('aria-controls');
      tab.setAttribute('aria-pressed', String(target === id));
      document.getElementById(target).hidden = target !== id;
    }
    form.querySelector('.settings-body').scrollTop = 0;
  }
  for (const tab of tabs) tab.onclick = () => activate(tab.getAttribute('aria-controls'));

  function updateFields() {
    const profile = fields.pdfStandard.value;
    const required = autoTags.has(profile);
    const noAttachments = profile.startsWith('pdfa-2');
    fields.tagged.checked = required || manualTags;
    fields.tagged.disabled = required;
    fields.creationDate.disabled = profile === 'none' && !pendingFiles.attachments.length;
    form.querySelector('#tag-hint').textContent = required
      ? 'Required by this PDF standard.' : 'Include structure for screen readers.';
    form.querySelector('#date-hint').textContent = fields.creationDate.disabled
      ? 'For ISO profiles or attachments' : 'ISO 8601 with time zone';
    form.querySelector('#profile-hint').textContent = noAttachments
      ? 'PDF/A-2 excludes attachments. Use PDF/A-3 to embed files.'
      : profile === 'pdfua-1' ? 'PDF/UA-1 enables tagging for accessible documents.'
      : profile.startsWith('pdfa-3') ? 'PDF/A-3 supports archiving with embedded files.'
      : 'Print scale adjusts the content from 10% to 200% without resizing the paper.';
    form.querySelector('#opt-attachments').disabled = noAttachments;
    form.querySelector('#attachment-hint').textContent = noAttachments
      ? 'Choose another standard to include files.' : 'Embed files such as invoice XML in the PDF.';
    for (const [id, visible] of [['settings-dimensions', fields.size.value === 'Custom'],
      ['settings-margins', fields.margin.value === 'custom']]) {
      const section = document.getElementById(id);
      section.hidden = !visible;
      for (const input of section.querySelectorAll('input')) input.disabled = !visible;
    }
  }

  function drawFiles(group) {
    const entries = pendingFiles[group.dataset.type];
    group.querySelector('.file-list').replaceChildren(...entries.map((entry, index) =>
      fileRow(entry, () => {
        entries.splice(index, 1);
        drawFiles(group);
        updateFields();
        setError();
      })
    ));
  }
  for (const group of groups) {
    const input = group.querySelector('input');
    input.onchange = () => {
      const type = group.dataset.type;
      for (const file of input.files) pendingFiles[type].push(fileDescriptor(file, type));
      input.value = '';
      drawFiles(group);
      updateFields();
    };
  }

  function populate(options, reset = false) {
    form.reset();
    setError();
    for (const [key, field] of Object.entries(quick)) {
      if (!reset) fields[key].value = field.value;
    }
    fields.pdfStandard.value = options.pdfStandard || 'none';
    fields.scale.value = Number(((options.scale ?? 1) * 100).toFixed(6));
    slider.value = fields.scale.value;
    fields.compress.checked = options.compress !== false;
    manualTags = Boolean(options.tagged);
    for (const key of ['lang', 'creationDate', ...Object.keys(templates)]) fields[key].value = options[key] || '';
    sides.forEach((side, i) => { fields[side].value = options.margins?.[i] ?? 15; });
    pendingFiles = {};
    for (const group of groups) {
      const type = group.dataset.type;
      pendingFiles[type] = (options[type] || []).map(entry => ({ ...entry }));
      drawFiles(group);
    }
    updateFields();
  }

  function open(section = 'settings-output') {
    opening = {};
    populate(applied);
    activate(section);
    dialog.showModal();
  }

  trigger.onclick = () => open();
  quick.margin.addEventListener('change', event => {
    if (quick.margin.value === 'custom') {
      event.stopImmediatePropagation();
      quick.margin.value = lastMargin;
      open('settings-page');
      fields.margin.value = 'custom';
      updateFields();
    } else {
      lastMargin = quick.margin.value;
      delete applied.margins;
      refreshButton();
    }
  });
  form.querySelector('#close-settings').onclick = form.querySelector('#settings-cancel').onclick = () => dialog.close();
  form.querySelector('#settings-reset').onclick = () => populate({}, true);
  dialog.onclose = () => {
    opening = null;
    pendingFiles = null;
    for (const list of form.querySelectorAll('.file-list')) list.replaceChildren();
  };
  form.oninput = event => {
    setError();
    if (event.target === fields.tagged) manualTags = fields.tagged.checked;
    updateFields();
  };
  for (const button of form.querySelectorAll('[data-field]')) {
    button.onclick = () => {
      const key = button.dataset.field;
      const editor = fields[key];
      editor.setRangeText(templates[key], editor.selectionStart, editor.selectionEnd, 'end');
      editor.focus();
    };
  }

  function validate() {
    if (!fields.scale.validity.valid) {
      activate('settings-output');
      setError('Enter a percentage from 10 to 200. For example, use 80 for 0.8×.');
      fields.scale.focus();
      return false;
    }
    const lang = fields.lang.value.trim();
    const date = fields.creationDate.value.trim();
    fields.lang.setCustomValidity('');
    if (lang) {
      try { Intl.getCanonicalLocales(lang); }
      catch { fields.lang.setCustomValidity('Use a language tag such as tr-TR or en-US.'); }
    }
    const validDate = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/.test(date)
      && Number.isFinite(Date.parse(date)) && new Date(date.slice(0, 10)).toISOString().startsWith(date.slice(0, 10));
    fields.creationDate.setCustomValidity(!date || validDate ? '' : 'Use 2026-01-01T00:00:00Z or a time zone such as +03:00.');
    for (const field of form.querySelectorAll('.file-row input[required]')) {
      field.setCustomValidity(field.value.trim() ? '' : 'Enter a value.');
    }
    const invalid = form.querySelector(':invalid');
    if (invalid) {
      activate(invalid.closest('section').id);
      invalid.reportValidity();
      return false;
    }
    if (pendingFiles.attachments.length && fields.pdfStandard.value.startsWith('pdfa-2')) {
      activate('settings-files');
      setError('Remove attachments or choose a standard that supports them, such as PDF/A-3.');
      return false;
    }
    return true;
  }

  form.onsubmit = async event => {
    event.preventDefault();
    if (!validate()) return;
    const session = opening;
    const options = {
      pdfStandard: fields.pdfStandard.value,
      scale: fields.scale.valueAsNumber / 100,
      compress: fields.compress.checked,
      tagged: manualTags,
      lang: fields.lang.value.trim(),
      creationDate: fields.creationDate.disabled ? '' : fields.creationDate.value.trim(),
      headerTemplate: fields.headerTemplate.value,
      footerTemplate: fields.footerTemplate.value,
    };
    if (fields.margin.value === 'custom') options.margins = sides.map(side => fields[side].valueAsNumber);
    const page = Object.fromEntries(Object.keys(quick).map(key => [key, fields[key].value]));
    const apply = form.querySelector('#settings-apply');
    apply.disabled = true;
    form.querySelector('.settings-body').inert = true;
    form.querySelector('#settings-reset').disabled = true;
    try {
      for (const [type, entries] of Object.entries(pendingFiles)) {
        options[type] = await Promise.all(entries.map(async entry => ({
          ...entry, data: entry.data ?? new Uint8Array(await entry.file.arrayBuffer()),
        })));
      }
      if (!dialog.open || session !== opening) return;
      for (const [key, field] of Object.entries(quick)) field.value = page[key];
      document.querySelector('#opt-custom-wrap').hidden = page.size !== 'Custom';
      load(options);
      dialog.close();
      onApply();
    } catch (err) {
      setError(err.message);
    } finally {
      apply.disabled = false;
      form.querySelector('.settings-body').inert = false;
      form.querySelector('#settings-reset').disabled = false;
    }
  };

  function refreshButton() {
    const changed = (applied.scale ?? 1) !== 1 || applied.compress === false ||
      applied.tagged || (applied.pdfStandard || 'none') !== 'none' || applied.lang ||
      applied.creationDate || applied.headerTemplate || applied.footerTemplate || applied.margins ||
      applied.attachments?.length || applied.fonts?.length || applied.images?.length;
    trigger.classList.toggle('modified', Boolean(changed));
  }
  function load(options = {}) {
    applied = options;
    lastMargin = quick.margin.value;
    refreshButton();
  }
  return {
    load,
    get options() { return applied; },
    get margin() {
      return quick.margin.value === 'custom'
        ? (applied.margins ?? [15, 15, 15, 15]).map(value => value + 'mm').join(' ')
        : quick.margin.value === 'auto' ? undefined : quick.margin.value;
    },
  };
}
