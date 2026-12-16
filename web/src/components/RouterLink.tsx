/** Lien interne (React Router) avec le style des liens Material UI. */
import Link, { type LinkProps } from '@mui/material/Link';
import { Link as RouterLinkBase } from 'react-router';

export function RouterLink({ to, ...props }: LinkProps & { to: string }) {
  return <Link component={RouterLinkBase} to={to} underline="hover" {...props} />;
}
