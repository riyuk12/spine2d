import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ThemeName = 'dark' | 'light' | 'hc';
export type Density = 'comfortable' | 'compact';

interface ThemeContextValue {
  theme: ThemeName;
  density: Density;
  setTheme: (t: ThemeName) => void;
  setDensity: (d: Density) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const THEME_KEY = 's2d.ui.theme';
const DENSITY_KEY = 's2d.ui.density';

function readStorage<T extends string>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const v = window.localStorage.getItem(key);
    return (v as T) ?? fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

export interface ThemeProviderProps {
  children: ReactNode;
  defaultTheme?: ThemeName;
  defaultDensity?: Density;
}

export function ThemeProvider({
  children,
  defaultTheme = 'dark',
  defaultDensity = 'comfortable',
}: ThemeProviderProps): JSX.Element {
  const [theme, setThemeState] = useState<ThemeName>(() =>
    readStorage<ThemeName>(THEME_KEY, defaultTheme),
  );
  const [density, setDensityState] = useState<Density>(() =>
    readStorage<Density>(DENSITY_KEY, defaultDensity),
  );

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    writeStorage(THEME_KEY, theme);
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.density = density;
    writeStorage(DENSITY_KEY, density);
  }, [density]);

  const setTheme = useCallback((t: ThemeName) => setThemeState(t), []);
  const setDensity = useCallback((d: Density) => setDensityState(d), []);
  const toggleTheme = useCallback(() => {
    setThemeState((cur) =>
      cur === 'dark' ? 'light' : cur === 'light' ? 'hc' : 'dark',
    );
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, density, setTheme, setDensity, toggleTheme }),
    [theme, density, setTheme, setDensity, toggleTheme],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside <ThemeProvider>');
  }
  return ctx;
}
