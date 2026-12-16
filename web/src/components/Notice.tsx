/** Message de retour après une action (succès ou erreur), en bas de l'écran. */
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';

export interface NoticeValue {
  tone: 'ok' | 'error';
  text: string;
}

export function Notice({ notice, onClose }: { notice: NoticeValue | null; onClose?: () => void }) {
  return (
    <Snackbar
      open={notice !== null}
      // Les erreurs restent affichées jusqu'à fermeture, les succès disparaissent seuls.
      autoHideDuration={notice?.tone === 'ok' ? 6000 : null}
      onClose={(_event, reason) => reason !== 'clickaway' && onClose?.()}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    >
      <Alert
        severity={notice?.tone === 'error' ? 'error' : 'success'}
        variant="filled"
        onClose={onClose}
        sx={{ maxWidth: 640 }}
      >
        {notice?.text}
      </Alert>
    </Snackbar>
  );
}
