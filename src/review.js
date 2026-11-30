/**
 * The built-in review screen. genkan() always opens it, and nothing is sent until a person presses Send.
 * 組み込みの確認画面です。genkan() が必ず開き、人が送信ボタンを押すまで何も送りません。
 */
import { ENTITY_TYPES } from './masking.js';
import { getLang, onLangChange, t } from './i18n.js';

// After any change, Send stays off for this long, so a click already on its way cannot send unread text
// 内容が変わった後、この時間は送信できない。押しかけていたクリックで、読んでいない文を送らないため
const SEND_PAUSE_MS = 1000;

const make = (tag, className, text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
};

/** Convert a DOM position in the preview to an offset in the original text. / 画面上の位置を、元の文章での位置に変える */
function toTextOffset(preview, node, offset, edge, textLength) {
  if (node === preview) {
    const child = preview.children[offset];
    return child ? Number(child.dataset.start) : textLength;
  }
  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  const segment = element?.closest('[data-start]');
  if (!segment || !preview.contains(segment)) return null;
  const start = Number(segment.dataset.start);
  const end = Number(segment.dataset.end);
  if (segment.dataset.kind === 'mask') return edge === 'start' ? start : end;
  if (node.nodeType === Node.TEXT_NODE) return start + offset;
  return offset === 0 ? start : end;
}

/** Resolves to true only when the person presses Send. / 人が送信ボタンを押したときだけ true を返します */
export function openReview(draft) {
  return new Promise((resolve) => {
    const dialog = make('dialog', 'review-dialog');
    dialog.setAttribute('aria-labelledby', 'review-title');
    let selection = null;
    let confirmed = false;
    let acknowledged = false;
    let pausedUntil = 0;

    // Only a real click or key press counts. Clicks made by page scripts are ignored.
    // 人のクリックとキー操作だけを受け付け、ページのスクリプトが起こしたクリックは無視する
    const onPersonClick = (button, action) =>
      button.addEventListener('click', (event) => {
        if (event.isTrusted) action();
      });

    const title = make('h2');
    title.id = 'review-title';
    const lead = make('p', 'card-desc');
    const warning = make('div', 'disclaimer-banner');
    warning.setAttribute('role', 'alert');
    const unresolved = make('div', 'disclaimer-banner');
    const tools = make('div', 'mask-tools');
    const hint = make('p', 'card-desc');
    const typeSelect = make('select');
    typeSelect.id = 'review-type';
    const maskButton = make('button', 'btn-primary btn-sm');
    maskButton.id = 'review-mask';
    maskButton.type = 'button';
    tools.append(hint, typeSelect, maskButton);
    const previewTitle = make('h3');
    const preview = make('div', 'code-preview');
    preview.id = 'review-preview';
    const promptTitle = make('h3');
    const promptDesc = make('p', 'card-desc');
    const prompt = make('pre', 'code-preview');
    prompt.id = 'review-prompt';
    const vaultTitle = make('h3');
    const vault = make('div', 'vault-list');
    vault.id = 'review-vault';
    const ackRow = make('label', 'checkbox-label review-ack');
    const ack = make('input');
    ack.type = 'checkbox';
    ack.id = 'review-ack';
    const ackText = make('span');
    ackRow.append(ack, ackText);
    const actions = make('div', 'review-actions');
    const cancelButton = make('button', 'btn-ghost');
    cancelButton.id = 'review-cancel';
    cancelButton.type = 'button';
    const sendButton = make('button', 'btn-accent');
    sendButton.id = 'review-send';
    sendButton.type = 'button';
    actions.append(cancelButton, sendButton);

    const left = make('div', 'review-column');
    left.append(previewTitle, tools, preview, vaultTitle, vault);
    const right = make('div', 'review-column');
    right.append(promptTitle, promptDesc, prompt);
    const columns = make('div', 'review-columns');
    columns.append(left, right);
    dialog.append(title, lead, warning, unresolved, columns, ackRow, actions);

    const canSend = () =>
      performance.now() >= pausedUntil &&
      draft.unresolved.length === 0 &&
      (draft.detectionOk === true || (acknowledged && ack.checked));
    const updateButtons = () => {
      sendButton.disabled = !canSend();
      maskButton.disabled = !selection;
    };

    const render = () => {
      title.textContent = t('reviewTitle');
      lead.textContent = t('reviewLead');
      warning.textContent = t('detectionWarning');
      warning.classList.toggle('hidden', draft.detectionOk === true);
      hint.textContent = t('maskHint');
      maskButton.textContent = t('maskSelectionBtn');
      previewTitle.textContent = t('reviewPreviewTitle');
      promptTitle.textContent = t('promptTitle');
      promptDesc.textContent = t('promptDesc');
      vaultTitle.textContent = t('reviewVaultTitle');
      ackText.textContent = t('reviewAckLabel');
      ackRow.classList.toggle('hidden', draft.detectionOk === true);
      cancelButton.textContent = t('reviewCancel');
      sendButton.textContent = t('reviewSend');

      const type = typeSelect.value || ENTITY_TYPES[0];
      typeSelect.setAttribute('aria-label', t('maskTypeLabel'));
      typeSelect.replaceChildren(
        ...ENTITY_TYPES.map((name) => {
          const option = make('option', '', t(`type_${name}`));
          option.value = name;
          return option;
        })
      );
      typeSelect.value = type;

      // No whitespace between the elements, so selections map to exact positions
      // 要素の間に空白を入れず、選んだ位置が正確に分かるようにする
      preview.replaceChildren(
        ...draft.segments.map((segment) => {
          const el = make('span', segment.kind === 'mask' ? 'mask-tag' : '', segment.text);
          el.dataset.kind = segment.kind;
          el.dataset.start = segment.start;
          el.dataset.end = segment.end;
          return el;
        })
      );
      // This exact string is sent / この文字列をそのまま送る
      prompt.textContent = draft.prompt;

      unresolved.classList.toggle('hidden', draft.unresolved.length === 0);
      unresolved.replaceChildren(
        make('strong', '', t('unresolvedTitle')),
        make('p', '', t('unresolvedDesc')),
        ...draft.unresolved.map((item, index) => {
          const row = make('div', 'vault-row');
          const label = make('span');
          label.append(
            make('span', 'mask-tag', item.isKey ? t('reviewFieldName') : t(`type_${item.type}`)),
            ' ',
            make('span', 'vault-orig', item.original)
          );
          const button = make('button', 'btn-ghost btn-sm', t('dismissBtn'));
          button.type = 'button';
          button.dataset.dismiss = index;
          onPersonClick(button, () => change(() => draft.dismiss(index)));
          row.append(label, button);
          return row;
        })
      );

      vault.replaceChildren(
        ...(draft.vault.length === 0 ? [make('p', 'card-desc', t('noEntitiesYet'))] : []),
        ...draft.vault.map((item) => {
          const row = make('div', 'vault-row');
          const button = make('button', 'btn-ghost btn-sm', t('unmaskBtn'));
          button.type = 'button';
          button.dataset.unmask = item.placeholder;
          button.setAttribute('aria-label', `${t('unmaskBtn')} ${item.placeholder}`);
          onPersonClick(button, () => change(() => draft.unmask(item.placeholder)));
          row.append(make('span', 'mask-tag', item.placeholder), make('span', 'vault-orig', item.original), button);
          return row;
        })
      );
      updateButtons();
    };

    // Any change needs a new confirmation / 内容が変わったら、確認し直す
    const change = (action) => {
      action();
      selection = null;
      ack.checked = false;
      acknowledged = false;
      pausedUntil = performance.now() + SEND_PAUSE_MS;
      setTimeout(updateButtons, SEND_PAUSE_MS + 20);
      render();
    };

    const onSelection = () => {
      const current = document.getSelection();
      if (!current?.rangeCount || !preview.contains(current.anchorNode)) return;
      const range = current.getRangeAt(0);
      const length = draft.payload.text.length;
      const start = range.collapsed
        ? null
        : toTextOffset(preview, range.startContainer, range.startOffset, 'start', length);
      const end = range.collapsed ? null : toTextOffset(preview, range.endContainer, range.endOffset, 'end', length);
      selection = start !== null && end !== null && start < end ? { start, end } : null;
      updateButtons();
    };

    const stopLang = onLangChange(() => render());
    const finish = () => {
      document.removeEventListener('selectionchange', onSelection);
      stopLang();
      // Remove the values from the page / 実値をページから消す
      dialog.replaceChildren();
      dialog.remove();
      resolve(confirmed);
    };

    document.addEventListener('selectionchange', onSelection);
    // Keep the text selection when the button is pressed / ボタンを押しても文字の選択を消さない
    maskButton.addEventListener('mousedown', (event) => event.preventDefault());
    onPersonClick(maskButton, () => {
      if (!selection) return;
      const { start, end } = selection;
      change(() => draft.maskSelection(start, end, typeSelect.value));
    });
    // A "change" event is trusted even after a script's click(), so check the click itself. The label is
    // included, because clicking it also clicks the checkbox.
    // change イベントは、スクリプトの click() でも isTrusted になるため、クリックで確かめる。
    // ラベルを押してもチェックが変わるので、ラベルも対象にする
    ackRow.addEventListener(
      'click',
      (event) => {
        if (event.isTrusted) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      true
    );
    onPersonClick(ack, () => {
      acknowledged = ack.checked;
      updateButtons();
    });
    cancelButton.addEventListener('click', () => dialog.close());
    onPersonClick(sendButton, () => {
      if (!canSend()) return;
      confirmed = true;
      dialog.close();
    });
    dialog.addEventListener('close', finish, { once: true });

    dialog.lang = getLang();
    render();
    document.body.append(dialog);
    dialog.showModal();
    // Focus Cancel, so that a stray Enter does not send / うっかり Enter を押しても送らないようにする
    cancelButton.focus();
  });
}
