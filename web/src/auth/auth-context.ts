/**
 * Utilisateur connecté, accessible partout via `useAuth()`.
 */
import { createContext, useContext } from 'react';
import type { User } from '../api/client';

export interface AuthContextValue {
  user: User;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth doit être utilisé sous <AuthGate>');
  return value;
}
