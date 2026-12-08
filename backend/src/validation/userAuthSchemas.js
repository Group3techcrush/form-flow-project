import { z } from 'zod';
import { checkUserPasswordPolicy } from '../auth/password.js';
import { USER_THEMES } from '../models/user.js';
import { timeZoneName } from './timeZone.js';
import { USER_LIMITS as L } from './userLimits.js';

const requiredString = (label) =>
  z.string({
    error: (issue) => (issue.input === undefined ? `${label} is required` : `${label} must be a string`),
  });

const collapseWhitespace = (s) => s.trim().replace(/\s+/g, ' ');

export const emailField = requiredString('Email')
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(L.email.max, `Email must be at most ${L.email.max} characters`)
  .pipe(z.email('Must be a valid email address'));

export const displayNameField = requiredString('Display name')
  .transform(collapseWhitespace)
  .pipe(
    z
      .string()
      .min(1, 'Display name is required')
      .min(L.displayName.min, `Display name must be at least ${L.displayName.min} characters`)
      .max(L.displayName.max, `Display name must be at most ${L.displayName.max} characters`),
  );

export const newPasswordField = (label = 'Password') =>
  requiredString(label).superRefine((val, ctx) => {
    if (val.length === 0) {
      ctx.addIssue({ code: 'custom', message: `${label} is required` });
      return;
    }
    const problem = checkUserPasswordPolicy(val);
    if (problem) {
      ctx.addIssue({
        code: 'custom',
        message: label === 'Password' ? problem : problem.replace(/^Password/, label),
      });
    }
  });

const existingPasswordField = (label = 'Password') =>
  requiredString(label)
    .min(1, `${label} is required`)
    .max(L.password.max, `${label} must be at most ${L.password.max} characters`);

const strictObjectOptions = {
  error: (issue) => (issue.code === 'invalid_type' ? 'Request body must be a JSON object' : undefined),
};

export const registerSchema = z.strictObject(
  {
    email: emailField,
    displayName: displayNameField,
    password: newPasswordField('Password'),
  },
  strictObjectOptions,
);

export const userLoginSchema = z.strictObject(
  {
    email: emailField,
    password: existingPasswordField('Password'),
  },
  strictObjectOptions,
);

export const changePasswordSchema = z.strictObject(
  {
    currentPassword: existingPasswordField('Current password'),
    newPassword: newPasswordField('New password'),
  },
  strictObjectOptions,
);

export const deleteAccountSchema = z.strictObject(
  {
    password: existingPasswordField('Password'),
  },
  strictObjectOptions,
);

/** PATCH /api/auth/me: change any of the profile and preference fields; at least one. */
export const updateProfileSchema = z
  .strictObject(
    {
      displayName: displayNameField.optional(),
      theme: z.enum(USER_THEMES, { error: `Theme must be one of ${USER_THEMES.join(', ')}` }).optional(),
      timeZone: timeZoneName.optional(),
    },
    strictObjectOptions,
  )
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
