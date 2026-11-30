'use strict';
// The first-run setup code (TDC-Dental-Dashboard#28).
// SETUP_CODE from the YAML or .env is trimmed. A code shorter than 8
// characters is too easy to guess, so it is ignored and the Dashboard
// makes one up instead (and says so in the log).

const MIN_LENGTH = 8;

function chooseSetupCode(raw) {
  const code = String(raw || '').trim();
  if (!code) return { code: '', warning: '' };
  if (code.length < MIN_LENGTH) {
    return { code: '', warning: `SETUP_CODE is shorter than ${MIN_LENGTH} characters, so it is not used. A setup code was made up instead (see below).` };
  }
  return { code, warning: '' };
}

module.exports = { chooseSetupCode, MIN_LENGTH };
