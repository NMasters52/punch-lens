const ONBOARDING_DISMISSED_KEY = 'punch-lens.onboarding-dismissed';

export function isOnboardingDismissed(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setOnboardingDismissed(dismissed: boolean): void {
  try {
    if (dismissed) {
      localStorage.setItem(ONBOARDING_DISMISSED_KEY, '1');
    } else {
      localStorage.removeItem(ONBOARDING_DISMISSED_KEY);
    }
  } catch {
    // Preference still applies for this session when storage is unavailable.
  }
}
