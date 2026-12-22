import { useEffect } from 'react';
import './hp.css';

/** Harry Potter görünümü: kök öğeye tema işareti koyar; bütün renkler hp.css'teki değişkenlerden gelir. */
export function useHpTheme(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    document.documentElement.dataset.theme = 'hp';
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, [active]);
}
