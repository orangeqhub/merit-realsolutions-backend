'use strict';

const PASSWORD_POLICY = {
  minLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireNumber: true,
  requireSpecial: true,
};

const SPECIAL_CHARS = /[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/;

function validatePasswordPolicy(password) {
  const errors = [];
  const value = String(password || '');

  if (value.length < PASSWORD_POLICY.minLength) {
    errors.push(`Password must be at least ${PASSWORD_POLICY.minLength} characters.`);
  }
  if (PASSWORD_POLICY.requireUppercase && !/[A-Z]/.test(value)) {
    errors.push('Password must include at least one uppercase letter.');
  }
  if (PASSWORD_POLICY.requireLowercase && !/[a-z]/.test(value)) {
    errors.push('Password must include at least one lowercase letter.');
  }
  if (PASSWORD_POLICY.requireNumber && !/\d/.test(value)) {
    errors.push('Password must include at least one number.');
  }
  if (PASSWORD_POLICY.requireSpecial && !SPECIAL_CHARS.test(value)) {
    errors.push('Password must include at least one special character.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function getPasswordStrength(password) {
  const value = String(password || '');
  if (!value) return { score: 0, label: 'Empty' };

  let score = 0;
  if (value.length >= 8) score += 1;
  if (value.length >= 12) score += 1;
  if (/[a-z]/.test(value)) score += 1;
  if (/[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value)) score += 1;
  if (SPECIAL_CHARS.test(value)) score += 1;

  const labels = ['Very Weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very Strong'];
  return {
    score: Math.min(score, 5),
    label: labels[Math.min(score, labels.length - 1)],
  };
}

function assertPasswordPolicy(password) {
  const result = validatePasswordPolicy(password);
  if (!result.valid) {
    const error = new Error('PASSWORD_POLICY_VIOLATION');
    error.details = result.errors;
    throw error;
  }
}

module.exports = {
  PASSWORD_POLICY,
  validatePasswordPolicy,
  getPasswordStrength,
  assertPasswordPolicy,
};
