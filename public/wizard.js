const abortMessage = 'Möchtest du den Vorgang wirklich abbrechen? Deine noch nicht gespeicherten Angaben gehen verloren.';
const controls = 'input:not([type=button]),select,textarea';
const marker = 'vehicleWizard';

export function wizardDestination(steps, current, reviewed, visited) {
  if (reviewed) return steps.find((id) => !visited.has(id)) || 'review';
  return steps[steps.indexOf(current) + 1] || 'review';
}

export function wizardProblem(step) {
  for (const field of step.querySelectorAll(controls)) {
    if (!field.disabled && !field.validity.valid) return [field.validationMessage || 'Bitte prüfe deine Eingabe.', field];
    if (!field.disabled && field.required && ['text', 'textarea'].includes(field.type) && !field.value.trim())
      return ['Bitte gib einen Wert ein.', field];
  }
  for (const photo of step.querySelectorAll('[data-photo]')) {
    if (photo.uploading || ((photo.dataset.required === 'true' || photo.file) && !photo.url))
      return ['Bitte lade das Foto „' + photo.dataset.photo + '“ fertig hoch.', photo.querySelector('input')];
  }
  return null;
}

function answerText(step) {
  const values = [];
  for (const field of step.querySelectorAll(controls)) {
    if (field.disabled || field.type === 'hidden' || field.readOnly) continue;
    if (field.type === 'file') {
      const photo = field.closest('[data-photo]');
      if (photo?.url) values.push(photo.dataset.photo + ' bereit');
      continue;
    }
    const text = field.tagName === 'SELECT' ? field.selectedOptions[0]?.textContent :
      field.type === 'checkbox' ? (field.checked ? 'Ja' : 'Nein') :
      field.type === 'datetime-local' && field.dataset.manual !== 'yes'
        ? 'Aktuelle Zeit beim Speichern' : field.value;
    const label = field.closest('label')?.querySelector('span')?.textContent;
    if (text) {
      const unit = field.dataset.unit;
      const display = field.type === 'datetime-local' ?
        text.replace(/^(\d{4})-(\d{2})-(\d{2})T/, '$3.$2.$1 · ') :
        unit && field.type === 'number' ? new Intl.NumberFormat('de-DE').format(Number(text)) + ' ' + unit : text;
      values.push(label && label !== step.dataset.label && field.type !== 'datetime-local'
        ? label + ': ' + display : display);
    }
  }
  const balance = step.querySelector('.inventory-delta');
  if (balance?.textContent) values.push(balance.textContent);
  return values.join(' · ') || 'Keine Angabe';
}

export function mountWizard(form, context) {
  const document = form.ownerDocument, win = document.defaultView;
  const main = form.closest('main');
  const footer = form.querySelector(':scope > .row:last-child');
  const submit = footer.querySelector('[type=submit]');
  const cancel = footer.querySelector('[data-act=cancel]');
  const error = form.querySelector(':scope > .error');
  const key = context.key;
  const state = { vehicle: context.vehicle, operation: context.operation, account: context.account,
    current: '', answers: new Map(), visited: new Set(), validation: new Map(),
    reviewed: false, saving: false, pending: null };
  const head = document.createElement('div');
  head.className = 'wizard-head';
  head.innerHTML = '<p class="wizard-vehicle"></p><p class="wizard-count"></p><progress aria-label="Fortschritt"></progress>';
  head.firstElementChild.textContent = [context.vehicle.name, context.vehicle.plate, context.vehicle.model].filter(Boolean).join(' · ');
  let headingSequence = 0;
  const issueHeading = (node, text) => {
    const h = document.createElement('h2');
    h.id = 'wizard-heading-' + ++headingSequence;
    h.tabIndex = -1;
    h.textContent = text;
    node.prepend(h);
    node.setAttribute('aria-labelledby', h.id);
  };
  const review = document.createElement('section');
  review.className = 'wizard-step wizard-review';
  issueHeading(review, 'Angaben überprüfen');
  const overview = review.appendChild(document.createElement('div'));
  const answers = review.appendChild(document.createElement('ul'));
  const navButton = (text) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    return b;
  };
  const back = navButton('Zurück'), next = navButton('Weiter');
  next.className = 'primary';
  form.prepend(head);
  error.before(review);
  footer.classList.add('wizard-footer');
  footer.prepend(back);
  submit.before(next);
  cancel.textContent = 'Abbrechen';
  form.noValidate = true;
  form.classList.add('wizard');
  main.classList.add('wizard-main');
  const owned = new Set();
  const steps = () => [...form.querySelectorAll('[data-step]')];
  function initialize(node) {
    if (owned.has(node)) return;
    owned.add(node);
    node.classList.add('wizard-step');
    const label = node.dataset.label || node.querySelector('[name=name]')?.value || 'Neuer Artikel';
    issueHeading(node, label);
    for (const caption of node.querySelectorAll('.field > span:first-child'))
      if (caption.textContent === label) caption.classList.add('wizard-matching-label');
  }
  function available() {
    return steps().filter((step) => {
      initialize(step);
      const condition = step.dataset.when;
      const relevant = !condition || context.relevant(condition, form);
      for (const field of step.querySelectorAll(controls)) {
        if (!relevant && !field.disabled) {
          field.disabled = true;
          field.dataset.wizardDisabled = '';
        } else if (relevant && Object.hasOwn(field.dataset, 'wizardDisabled')) {
          field.disabled = false;
          delete field.dataset.wizardDisabled;
        }
      }
      if (!relevant) {
        state.visited.delete(step.dataset.step);
        state.answers.delete(step.dataset.step);
      }
      return relevant;
    });
  }
  const visibleSteps = () => available().map((node) => node.dataset.step);
  const focus = (node) => node?.focus();
  function paint(target, moveFocus = true) {
    const list = available(), ids = list.map((step) => step.dataset.step);
    state.current = target === 'review' || ids.includes(target) ? target : ids[0] || 'review';
    for (const step of steps()) step.hidden = step.dataset.step !== state.current;
    review.hidden = state.current !== 'review';
    const index = ids.indexOf(state.current);
    head.querySelector('.wizard-count').textContent = review.hidden ? 'Frage ' + (index + 1) + ' von ' + ids.length : 'Zusammenfassung';
    const bar = head.querySelector('progress');
    bar.max = list.length + 1;
    bar.value = review.hidden ? index + 1 : list.length;
    back.hidden = index === 0 || !!state.pending;
    next.hidden = !review.hidden;
    submit.hidden = review.hidden;
    if (!review.hidden) {
      overview.textContent = context.overview(form);
      answers.replaceChildren();
      for (const step of list) {
        const li = answers.appendChild(document.createElement('li'));
        const text = li.appendChild(document.createElement('div'));
        const title = text.appendChild(document.createElement('strong'));
        title.textContent = step.querySelector('[name=name]')?.value.trim() || step.querySelector('h2').textContent;
        const detail = text.appendChild(document.createElement('p'));
        const value = answerText(step);
        detail.textContent = value;
        if (/nachlegen|fehlen/.test(value)) detail.className = 'wizard-deficit';
        state.answers.set(step.dataset.step, value);
        const edit = li.appendChild(navButton('Bearbeiten'));
        edit.setAttribute('aria-label', title.textContent + ' bearbeiten');
        edit.disabled = !!state.pending;
        edit.onclick = () => {
          state.reviewed = true;
          error.textContent = '';
          paint(step.dataset.step);
        };
      }
    }
    if (moveFocus) {
      const targetPanel = review.hidden ? list.find((step) => step.dataset.step === state.current) : review;
      focus(targetPanel?.querySelector('h2'));
    }
  }
  function check(step) {
    const problem = wizardProblem(step);
    state.validation.set(step.dataset.step, !problem);
    if (problem) {
      paint(step.dataset.step, false);
      error.textContent = problem[0];
      if (problem[1]?.closest('details')) problem[1].closest('details').open = true;
      focus(problem[1]);
      return false;
    }
    state.visited.add(step.dataset.step);
    state.answers.set(step.dataset.step, answerText(step));
    return true;
  }
  function advance() {
    const list = available();
    const step = list.find((node) => node.dataset.step === state.current);
    if (!step || !check(step)) return;
    error.textContent = '';
    const target = wizardDestination(visibleSteps(), state.current, state.reviewed, state.visited);
    if (target === 'review' && !available().every(check)) return;
    paint(target);
  }
  back.onclick = () => {
    const ids = visibleSteps();
    error.textContent = '';
    state.reviewed = false;
    const index = ids.indexOf(state.current);
    if (index !== 0) paint(ids[index === -1 ? ids.length - 1 : index - 1]);
  };
  next.onclick = advance;
  function markChanged(event) {
    form.dataset.dirty = '';
    const id = event?.target.closest('[data-step]')?.dataset.step;
    state.validation.delete(id);
    error.textContent = '';
  }
  form.addEventListener('input', markChanged);
  form.addEventListener('change', markChanged);
  form.addEventListener('change', (event) => {
    if (['km', 'damageToggle', 'material'].includes(event.target.name))
      queueMicrotask(() => { if (form.isConnected) paint(state.current, false); });
  });
  const sendLabel = submit.textContent;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (state.saving) return;
    if (state.current !== 'review') return advance();
    if (!state.pending && !available().every(check)) return;
    state.saving = true;
    form.dataset.dirty = '';
    submit.disabled = true;
    form.setAttribute('aria-busy', 'true');
    for (const button of answers.querySelectorAll('button')) button.disabled = true;
    back.disabled = true;
    cancel.disabled = true;
    submit.textContent = 'Wird gespeichert …';
    error.textContent = '';
    try {
      await context.refresh(state.account);
      if (!state.pending) state.pending = { payload: context.payload(new FormData(form), form), uncertain: false };
      await context.save(state.pending.payload, key);
      destroy();
      context.done();
    } catch (failure) {
      const uncertain = !!state.pending && (state.pending.uncertain || failure.uncertain) &&
        (!failure.status || failure.status === 401 || failure.status === 403 || failure.status >= 500);
      if (uncertain) {
        state.pending.uncertain = true;
      } else state.pending = null;
      paint('review', false);
      error.textContent = failure.message + (uncertain ? ' Der Speicherstatus ist unklar. Beim erneuten Prüfen verwendet die App denselben Vorgangsschlüssel.' : '');
      error.tabIndex = -1;
      focus(error);
    } finally {
      state.saving = false;
      submit.disabled = false;
      submit.textContent = state.pending ? 'Speicherstatus prüfen' : sendLabel;
      form.removeAttribute('aria-busy');
      back.disabled = false;
      cancel.disabled = false;
    }
  };
  let leaveDialog;
  function requestLeave(callback) {
    if (state.saving) return;
    if (!form.hasAttribute('data-dirty') && !state.pending) {
      destroy();
      callback();
      return;
    }
    if (leaveDialog?.open) return;
    leaveDialog = document.createElement('dialog');
    leaveDialog.className = 'image-dialog wizard-abort';
    leaveDialog.innerHTML = '<h2>Vorgang abbrechen?</h2><p></p><form method="dialog" class="row"><button value="stay" autofocus>Weiter bearbeiten</button><button class="danger" value="leave">Vorgang abbrechen</button></form>';
    leaveDialog.querySelector('p').textContent = abortMessage;
    if (state.pending) leaveDialog.querySelector('p').append(' Der Server könnte den Vorgang bereits gespeichert haben.');
    const previous = document.activeElement;
    leaveDialog.addEventListener('close', () => {
      const leaving = leaveDialog.returnValue === 'leave';
      leaveDialog.remove();
      if (leaving) { destroy(); callback(); }
      else focus(previous);
    }, { once: true });
    main.append(leaveDialog);
    leaveDialog.showModal();
  }
  function onPop() {
    if (win.history.state?.[marker] === key) return;
    win.history.pushState({ [marker]: key }, '');
    requestLeave(context.cancel);
  }
  function destroy() {
    win.removeEventListener('popstate', onPop);
    if (win.history.state?.[marker] === key) win.history.back();
    state.answers.clear();
    state.pending = null;
  }
  win.history.pushState({ [marker]: key }, '');
  win.addEventListener('popstate', onPop);
  paint(visibleSteps()[0], false);
  return {
    form, state, requestLeave, markChanged,
    add(node) { markChanged(); paint(node.dataset.step); },
  };
}
