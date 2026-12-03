export const APP_VERSION = 'V-12';
export const APP_RELEASE_DATE = '02/12/2026';

export type AppEnvironment = 'dev' | 'prod';

export function getAppEnvironment(): AppEnvironment {
  const envMode = import.meta.env.VITE_APP_ENV;
  if (envMode === 'prod' || envMode === 'production') return 'prod';
  if (envMode === 'dev' || envMode === 'development') return 'dev';

  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (
      host === 'agenda-pernam-prod.web.app' ||
      host === 'agenda-pernam-prod.firebaseapp.com'
    ) {
      return 'prod';
    }
  }
  return 'dev';
}

export function getEnvironmentUrls() {
  return {
    devUrl: 'https://agenda-pernam-dev.web.app',
    prodUrl: 'https://agenda-pernam-prod.web.app',
  };
}
