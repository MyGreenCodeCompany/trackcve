/**
 * Mise en page commune : menu latéral (fixe sur grand écran, escamotable sur mobile)
 * et zone de contenu. `<Outlet />` affiche l'écran correspondant à l'URL.
 */
import AppBar from '@mui/material/AppBar';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Toolbar from '@mui/material/Toolbar';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth/auth-context';
import {
  BellIcon,
  DashboardIcon,
  FolderIcon,
  LinkIcon,
  LogoutIcon,
  GroupIcon,
  MailIcon,
  ServerIcon,
  MenuIcon,
  ShieldIcon,
} from './icons';
import { PageTransition } from './motion';
import { LanguageSwitcher } from './LanguageSwitcher';
import { ThemeSwitcher } from './ThemeSwitcher';
import { t } from '../i18n';

const DRAWER_WIDTH = 248;

/** adminOnly : visible seulement par les administrateurs. */
const NAV_ITEMS: { to: string; label: string; icon: ReactNode; adminOnly?: boolean }[] = [
  { to: '/', label: t('Tableau de bord'), icon: <DashboardIcon /> },
  { to: '/vulnerabilites', label: t('Vulnérabilités'), icon: <ShieldIcon /> },
  { to: '/projets', label: t('Projets'), icon: <FolderIcon /> },
  { to: '/serveurs', label: t('Serveurs'), icon: <ServerIcon /> },
  { to: '/connexions', label: t('Connexions'), icon: <LinkIcon /> },
  { to: '/parametres/alertes', label: t('Alertes'), icon: <BellIcon /> },
  { to: '/parametres/mail', label: t('Serveur mail'), icon: <MailIcon />, adminOnly: true },
  { to: '/utilisateurs', label: t('Utilisateurs'), icon: <GroupIcon />, adminOnly: true },
];

/** Logo : un bouclier et le nom de l'application. */
function Brand() {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
      <ShieldIcon color="primary" />
      <Typography variant="h6" component="span" sx={{ fontWeight: 800 }}>
        TrackCVE
      </Typography>
    </Box>
  );
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const isActive = (to: string) =>
    to === '/' ? location.pathname === '/' : location.pathname.startsWith(to);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar>
        <Brand />
      </Toolbar>
      <List sx={{ px: 1.5, flex: 1 }}>
        {NAV_ITEMS.filter((item) => !item.adminOnly || user.role === 'admin').map((item) => (
          <ListItemButton
            key={item.to}
            component={NavLink}
            to={item.to}
            selected={isActive(item.to)}
            onClick={onNavigate}
            sx={{ borderRadius: 2, mb: 0.5 }}
          >
            <ListItemIcon sx={{ minWidth: 40 }}>{item.icon}</ListItemIcon>
            <ListItemText primary={item.label} />
          </ListItemButton>
        ))}
      </List>
      <Box sx={{ px: 3, pb: 2, display: 'flex', gap: 1 }}>
        <Box sx={{ flex: 3 }}>
          <ThemeSwitcher />
        </Box>
        <Box sx={{ flex: 2 }}>
          <LanguageSwitcher />
        </Box>
      </Box>
      <Divider />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 2 }}>
        <ListItemButton
          component={NavLink}
          to="/compte"
          onClick={onNavigate}
          sx={{ borderRadius: 2, minWidth: 0, gap: 1.5 }}
        >
          <Avatar sx={{ width: 32, height: 32, bgcolor: 'primary.main', fontSize: 14 }}>
            {user.email[0]?.toUpperCase()}
          </Avatar>
          <ListItemText
            primary={t('Mon compte')}
            secondary={user.email}
            slotProps={{ secondary: { noWrap: true } }}
          />
        </ListItemButton>
        <Tooltip title={t('Se déconnecter')}>
          <IconButton onClick={() => void logout()} aria-label={t('Se déconnecter')}>
            <LogoutIcon />
          </IconButton>
        </Tooltip>
      </Box>
    </Box>
  );
}

export function Layout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      {/* Barre du haut, sur mobile uniquement. */}
      <AppBar
        position="fixed"
        color="inherit"
        elevation={0}
        sx={{ display: { md: 'none' }, borderBottom: 1, borderColor: 'divider' }}
      >
        <Toolbar>
          <IconButton
            edge="start"
            onClick={() => setMobileOpen(true)}
            aria-label={t('Ouvrir le menu')}
          >
            <MenuIcon />
          </IconButton>
          <Box sx={{ ml: 1 }}>
            <Brand />
          </Box>
        </Toolbar>
      </AppBar>

      <Box component="nav" sx={{ width: { md: DRAWER_WIDTH }, flexShrink: { md: 0 } }}>
        <Drawer
          variant="temporary"
          open={mobileOpen}
          onClose={() => setMobileOpen(false)}
          sx={{
            display: { xs: 'block', md: 'none' },
            '& .MuiDrawer-paper': { width: DRAWER_WIDTH },
          }}
        >
          <Navigation onNavigate={() => setMobileOpen(false)} />
        </Drawer>
        <Drawer
          variant="permanent"
          open
          sx={{
            display: { xs: 'none', md: 'block' },
            '& .MuiDrawer-paper': { width: DRAWER_WIDTH },
          }}
        >
          <Navigation />
        </Drawer>
      </Box>

      <Box
        component="main"
        sx={{ flexGrow: 1, minWidth: 0, p: { xs: 2, sm: 3, lg: 4 }, mt: { xs: 7, md: 0 } }}
      >
        <Box sx={{ maxWidth: 1400, mx: 'auto' }}>
          {/* La clé force l'animation d'apparition à chaque changement d'écran. */}
          <PageTransition key={location.pathname}>
            <Outlet />
          </PageTransition>
        </Box>
      </Box>
    </Box>
  );
}
