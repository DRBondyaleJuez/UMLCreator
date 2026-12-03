import type { ThemeName } from '@diagram/render';
import { useEffect, useState } from 'react';

const query = '(prefers-color-scheme: dark)';

/** 'dark' or 'light', following the operating system and updating when it changes. */
export function useColorScheme(): ThemeName {
  const [scheme, setScheme] = useState<ThemeName>(() =>
    window.matchMedia(query).matches ? 'dark' : 'light',
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setScheme(media.matches ? 'dark' : 'light');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return scheme;
}
