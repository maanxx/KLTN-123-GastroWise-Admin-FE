import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LOGIN_ERROR_MESSAGES,
  LOGIN_MESSAGES,
  getLoginErrorMessage,
  hasLoginErrors,
  normalizeLoginEmail,
  validateLoginEmail,
  validateLoginForm,
  validateLoginPassword,
} from '../../../modules/auth/login-form';

describe('admin login validation', () => {
  it('requires an email (blank or whitespace only)', () => {
    assert.equal(validateLoginEmail(''), LOGIN_MESSAGES.emailRequired);
    assert.equal(validateLoginEmail('   '), LOGIN_MESSAGES.emailRequired);
  });

  it('rejects malformed emails', () => {
    for (const bad of [
      'admin',
      'admin@',
      '@gastrowise.vn',
      'admin@gastrowise',
      'admin@@gastrowise.vn',
      'ad min@gastrowise.vn',
      'admin@gastrowise.',
      'admin@.vn',
    ]) {
      assert.equal(validateLoginEmail(bad), LOGIN_MESSAGES.emailInvalid, bad);
    }
  });

  it('accepts well-formed emails and ignores surrounding spaces', () => {
    for (const good of [
      'admin@gastrowise.local',
      'owner.demo+1@gastrowise.vn',
      '  admin@gastrowise.vn  ',
    ]) {
      assert.equal(validateLoginEmail(good), undefined, good);
    }
    assert.equal(normalizeLoginEmail('  a@b.vn \n'), 'a@b.vn');
  });

  it('requires a password of at least 6 characters (LoginDto MinLength 6)', () => {
    assert.equal(validateLoginPassword(''), LOGIN_MESSAGES.passwordRequired);
    assert.equal(validateLoginPassword('12345'), LOGIN_MESSAGES.passwordTooShort);
    assert.equal(validateLoginPassword('123456'), undefined);
  });

  it('does not trim the password', () => {
    assert.equal(validateLoginPassword(' abcde'), undefined);
  });

  it('reports every invalid field at once', () => {
    const errors = validateLoginForm({ email: '', password: '' });
    assert.deepEqual(errors, {
      email: LOGIN_MESSAGES.emailRequired,
      password: LOGIN_MESSAGES.passwordRequired,
    });
    assert.equal(hasLoginErrors(errors), true);
  });

  it('returns no errors for valid input', () => {
    const errors = validateLoginForm({
      email: 'admin@gastrowise.vn',
      password: 'secret123',
    });
    assert.deepEqual(errors, {});
    assert.equal(hasLoginErrors(errors), false);
  });
});

describe('admin login error messages', () => {
  it('maps 401 to a generic invalid-credentials message', () => {
    const message = getLoginErrorMessage({
      response: { status: 401, data: { message: 'Invalid credentials' } },
    });
    assert.equal(message, LOGIN_ERROR_MESSAGES.invalidCredentials);
  });

  it('maps 429 to a wait-and-retry message', () => {
    assert.equal(
      getLoginErrorMessage({ response: { status: 429, data: {} } }),
      LOGIN_ERROR_MESSAGES.tooManyAttempts,
    );
  });

  it('shows the server message for other statuses (e.g. locked account)', () => {
    const locked = 'Tài khoản của bạn đang bị khóa bởi Quản trị viên!';
    assert.equal(
      getLoginErrorMessage({ response: { status: 403, data: { message: locked } } }),
      locked,
    );
    assert.equal(
      getLoginErrorMessage({
        response: { status: 400, data: { message: ['a', ' ', 'b'] } },
      }),
      'a, b',
    );
  });

  it('never shows transport details when there is no response', () => {
    const network = getLoginErrorMessage({
      message: 'Network Error',
      config: { url: 'https://api.example/auth/login', headers: { Authorization: 'Bearer x' } },
    });
    assert.equal(network, LOGIN_ERROR_MESSAGES.network);
    assert.equal(
      getLoginErrorMessage({ code: 'ECONNABORTED', message: 'timeout of 15000ms exceeded' }),
      LOGIN_ERROR_MESSAGES.timeout,
    );
  });

  it('falls back to a fixed message when the server sends none', () => {
    assert.equal(
      getLoginErrorMessage({ response: { status: 500, data: {} } }),
      LOGIN_ERROR_MESSAGES.fallback,
    );
    assert.equal(getLoginErrorMessage(undefined), LOGIN_ERROR_MESSAGES.network);
  });
});
