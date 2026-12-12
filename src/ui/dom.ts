export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  text = '',
  parent?: HTMLElement,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  parent?.appendChild(el);
  return el;
}

let clickSound: () => void = () => {};
/** UI не знает про аудио — звук клика подставляет main. */
export function setClickSound(fn: () => void): void {
  clickSound = fn;
}

/** Кнопка, реагирующая на click (работает и для тача, и для мыши). */
export function button(
  cls: string,
  text: string,
  parent: HTMLElement,
  onClick: () => void,
): HTMLButtonElement {
  const b = h('button', cls, text, parent);
  b.type = 'button';
  b.addEventListener('click', () => {
    clickSound();
    onClick();
  });
  return b;
}

/** Меняет textContent только при реальном изменении — без лишних reflow. */
export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
