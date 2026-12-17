import { readFileSync } from 'node:fs';

const template = readFileSync(new URL('../assets/marketing-email.html', import.meta.url), 'utf8');
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

function buttonTextColor(hexColor) {
  const channels = hexColor.slice(1).match(/../g).map((pair) => Number.parseInt(pair, 16) / 255);
  const [red, green, blue] = channels.map((channel) => channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4);
  return red * 0.2126 + green * 0.7152 + blue * 0.0722 > 0.179 ? '#000000' : '#FFFFFF';
}

function parseCtaUrl(input) {
  if (input === undefined || input === '') return '';
  let url;
  try {
    url = new URL(input);
  } catch {
    throw new Error('CTA URL must be an absolute HTTP or HTTPS URL, or an empty string.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('CTA URL must be an absolute HTTP or HTTPS URL without credentials.');
  }
  return url.href;
}

function renderEmail({ language, subject, preheader, headline, paragraphs, ctaLabel, ctaUrl,
  signature, unsubscribeLabel, accentColor }) {
  const copy = [language, subject, preheader, headline, ctaLabel, signature, unsubscribeLabel];
  if (!Array.isArray(paragraphs) || paragraphs.length === 0
    || ![...copy, ...paragraphs].every((value) => typeof value === 'string' && value.trim())) {
    throw new Error('Language, subject, preheader, headline, paragraphs, button label, signature, and unsubscribe label are required.');
  }
  if (/[\r\n]/.test(subject) || subject.length > 200) {
    throw new Error('Subject must be a single line of up to 200 characters.');
  }

  const href = parseCtaUrl(ctaUrl);
  const accent = /^#[0-9a-f]{6}$/i.test(accentColor) ? accentColor : '#4F46E5';
  const slots = {
    LANGUAGE: escapeHtml(language),
    SUBJECT: escapeHtml(subject),
    HEADLINE: escapeHtml(headline),
    PARAGRAPHS: paragraphs.map((paragraph) => `<p class="email-paragraph">${escapeHtml(paragraph)}</p>`)
      .join('\n                '),
    ACCENT: accent,
    BUTTON_TAG: href ? 'a' : 'span',
    BUTTON_ATTRIBUTES: href ? `href="${escapeHtml(href)}"` : 'aria-disabled="true"',
    BUTTON_TEXT: buttonTextColor(accent),
    CTA_LABEL: escapeHtml(ctaLabel),
    SIGNATURE: escapeHtml(signature),
    UNSUBSCRIBE_LABEL: escapeHtml(unsubscribeLabel),
  };
  const source = template.replace(/\[\[([A-Z_]+)\]\]/g, (_, slot) => slots[slot]);
  const preview = `<div data-hermes-email-preheader="true" class="email-preheader">${escapeHtml(preheader)}</div>`;
  const value = source.replace(/<body\b[^>]*>/i, (tag) => `${tag}\n    ${preview}`);
  return [
    { key: 'subject', type: 'STRING', value: subject },
    { key: 'body', type: 'TEXT', value,
      config: JSON.stringify({ editor: 'html', version: 1, source, preheader }) },
  ];
}

try {
  const copy = JSON.parse(readFileSync(0, 'utf8'));
  if (!copy || typeof copy !== 'object' || Array.isArray(copy)) throw new Error('Email input must be a JSON object.');
  process.stdout.write(`${JSON.stringify(renderEmail(copy))}\n`);
} catch (error) {
  const message = error instanceof SyntaxError ? 'Email input must be valid JSON.' : error.message;
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}
