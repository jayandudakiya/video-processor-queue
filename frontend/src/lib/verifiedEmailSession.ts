export const VERIFIED_EMAIL_STORAGE_KEY = 'video-processor:verified-email';

export interface VerifiedEmailSession {
  email: string;
  verificationToken: string;
  expiresAt: string;
}

export const isExpiredIsoTimestamp = (isoValue: string): boolean => {
  const timestamp = new Date(isoValue).getTime();
  return Number.isNaN(timestamp) || timestamp <= Date.now();
};

export const readStoredVerifiedEmail = (): VerifiedEmailSession | null => {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const rawValue = window.localStorage.getItem(VERIFIED_EMAIL_STORAGE_KEY);
    if (!rawValue) {
      return null;
    }

    const parsedValue = JSON.parse(rawValue) as Partial<VerifiedEmailSession>;
    if (
      typeof parsedValue.email !== 'string' ||
      typeof parsedValue.verificationToken !== 'string' ||
      typeof parsedValue.expiresAt !== 'string' ||
      isExpiredIsoTimestamp(parsedValue.expiresAt)
    ) {
      window.localStorage.removeItem(VERIFIED_EMAIL_STORAGE_KEY);
      return null;
    }

    return {
      email: parsedValue.email,
      verificationToken: parsedValue.verificationToken,
      expiresAt: parsedValue.expiresAt
    };
  } catch {
    window.localStorage.removeItem(VERIFIED_EMAIL_STORAGE_KEY);
    return null;
  }
};

export const persistVerifiedEmail = (session: VerifiedEmailSession | null): void => {
  if (typeof window === 'undefined') {
    return;
  }

  if (!session) {
    window.localStorage.removeItem(VERIFIED_EMAIL_STORAGE_KEY);
    return;
  }

  window.localStorage.setItem(VERIFIED_EMAIL_STORAGE_KEY, JSON.stringify(session));
};
