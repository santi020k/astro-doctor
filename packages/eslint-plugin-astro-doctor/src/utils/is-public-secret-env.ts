const SECRET_ENV_NAME_PARTS = new Set(['TOKEN', 'SECRET', 'PASSWORD', 'PRIVATE', 'KEY'])

export const isPublicSecretEnv = (variableName: string): boolean =>
  variableName.startsWith('PUBLIC_') &&
  variableName !== 'PUBLIC_TURNSTILE_SITE_KEY' &&
  variableName.split('_').some(namePart => SECRET_ENV_NAME_PARTS.has(namePart))
