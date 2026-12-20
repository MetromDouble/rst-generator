import { t, type Lang } from "./i18n";

export const qs = <T extends Element>(
  root: ParentNode,
  selector: string,
): T => {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`missing element: ${selector}`);
  return element;
};

export const qsa = <T extends Element>(
  root: ParentNode,
  selector: string,
): T[] => Array.from(root.querySelectorAll<T>(selector));

/**
 * Apply all static translations below ``root``.  Elements may carry
 * data-i18n (text), data-i18n-title, data-i18n-aria-label or
 * data-i18n-placeholder.
 */
export const applyTranslations = (root: ParentNode, lang: Lang) => {
  for (const element of qsa<HTMLElement>(root, "[data-i18n]")) {
    element.textContent = t(lang, element.dataset.i18n ?? "");
  }
  for (const element of qsa<HTMLElement>(root, "[data-i18n-title]")) {
    element.title = t(lang, element.dataset.i18nTitle ?? "");
  }
  for (const element of qsa<HTMLElement>(root, "[data-i18n-aria-label]")) {
    element.setAttribute(
      "aria-label",
      t(lang, element.dataset.i18nAriaLabel ?? ""),
    );
  }
  for (const element of qsa<HTMLInputElement>(
    root,
    "[data-i18n-placeholder]",
  )) {
    element.placeholder = t(lang, element.dataset.i18nPlaceholder ?? "");
  }
};

export const fmt = (value: number, digits = 3): string => {
  if (!Number.isFinite(value)) return "—";
  return value.toFixed(digits);
};

export const escapeHtml = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

export const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
};

export const downloadText = (
  text: string,
  filename: string,
  mime: string,
) => downloadBlob(new Blob([text], { type: mime }), filename);

export const downloadBytes = (
  bytes: Uint8Array | ArrayBuffer,
  filename: string,
  mime = "application/octet-stream",
) => {
  const part: BlobPart =
    bytes instanceof Uint8Array ? Uint8Array.from(bytes) : bytes.slice(0);
  downloadBlob(new Blob([part], { type: mime }), filename);
};
