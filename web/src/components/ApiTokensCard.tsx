/**
 * « Assistant IA (MCP) » dans Mon compte : jetons personnels qui permettent à un LLM
 * (Claude, etc.) de piloter TrackCVE avec les droits de l'utilisateur, via le serveur MCP.
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { api, type ApiToken } from '../api/client';
import { formatDateTime, useApi } from '../api/useApi';
import type { NoticeValue } from './Notice';
import { t } from '../i18n';

const MCP_URL = `${window.location.origin}/api/v1/mcp`;

/** Bloc de texte à copier (commande, configuration). */
function CopyBlock({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Box sx={{ position: 'relative' }}>
      <Box
        component="pre"
        sx={{
          m: 0,
          p: 1.5,
          pr: 10,
          borderRadius: 1,
          bgcolor: 'action.hover',
          fontSize: 12,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
        }}
      >
        {text}
      </Box>
      <Button
        size="small"
        sx={{ position: 'absolute', top: 6, right: 6 }}
        onClick={() =>
          void navigator.clipboard.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })
        }
      >
        {copied ? t('Copié') : t('Copier')}
      </Button>
    </Box>
  );
}

export function ApiTokensCard({ onNotice }: { onNotice: (n: NoticeValue) => void }) {
  const { data: tokens, reload } = useApi<ApiToken[]>('tokens');
  const [name, setName] = useState(t('Claude'));
  const [days, setDays] = useState('90');
  const [created, setCreated] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    try {
      const { token } = await api.post<{ id: number; token: string }>('tokens', {
        name,
        expiresInDays: days === 'none' ? null : Number(days),
      });
      setCreated(token);
      reload();
    } catch (err) {
      onNotice({ tone: 'error', text: (err as Error).message });
    }
  }

  async function revoke(token: ApiToken) {
    try {
      await api.delete(`tokens/${token.id}`);
      onNotice({
        tone: 'ok',
        text: t('Jeton « {name} » supprimé : il ne fonctionne plus.', { name: token.name }),
      });
      reload();
    } catch (err) {
      onNotice({ tone: 'error', text: (err as Error).message });
    }
  }

  return (
    <Card sx={{ maxWidth: 820 }}>
      <CardHeader
        title={t('Assistant IA (MCP)')}
        subheader={t(
          'Un assistant comme Claude peut consulter vos projets, serveurs et vulnérabilités, relancer un scan ou ignorer une faille, avec les mêmes droits que votre compte.',
        )}
      />
      <CardContent sx={{ pt: 0 }}>
        <Stack spacing={2.5}>
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
              {t('Adresse du serveur MCP')}
            </Typography>
            <CopyBlock text={MCP_URL} />
          </Box>

          <Stack
            component="form"
            direction={{ xs: 'column', sm: 'row' }}
            spacing={1.5}
            onSubmit={create}
          >
            <TextField
              label={t('Nom du jeton')}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              helperText={t('Ex. Claude Desktop, Claude Code')}
              sx={{ flex: 1 }}
            />
            <TextField
              select
              label={t('Validité')}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              sx={{ minWidth: 160 }}
            >
              <MenuItem value="30">{t('30 jours')}</MenuItem>
              <MenuItem value="90">{t('90 jours')}</MenuItem>
              <MenuItem value="365">{t('1 an')}</MenuItem>
              <MenuItem value="none">{t('Sans expiration')}</MenuItem>
            </TextField>
            <Box>
              <Button type="submit" variant="contained" sx={{ mt: 1 }}>
                {t('Créer un jeton')}
              </Button>
            </Box>
          </Stack>

          {tokens && tokens.length > 0 && (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>{t('Nom')}</TableCell>
                    <TableCell>{t('Jeton')}</TableCell>
                    <TableCell>{t('Expire')}</TableCell>
                    <TableCell>{t('Dernière utilisation')}</TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {tokens.map((token) => (
                    <TableRow key={token.id}>
                      <TableCell>{token.name}</TableCell>
                      <TableCell>
                        <code>{token.tokenHint}</code>
                      </TableCell>
                      <TableCell>{formatDateTime(token.expiresAt, t('jamais'))}</TableCell>
                      <TableCell>{formatDateTime(token.lastUsedAt, t('jamais'))}</TableCell>
                      <TableCell align="right">
                        <Button size="small" color="error" onClick={() => void revoke(token)}>
                          {t('Supprimer')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Stack>
      </CardContent>

      <Dialog open={created !== null} onClose={() => setCreated(null)} maxWidth="md" fullWidth>
        <DialogTitle>{t('Jeton créé')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <DialogContentText>
              {t(
                'Copiez-le maintenant : il ne sera plus affiché. Traitez-le comme un mot de passe.',
              )}
            </DialogContentText>
            <CopyBlock text={created ?? ''} />
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t('Claude Code : une commande')}
            </Typography>
            <CopyBlock
              text={`claude mcp add --transport http trackcve ${MCP_URL} --header "Authorization: Bearer ${created ?? ''}"`}
            />
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t('Autre client MCP (configuration JSON)')}
            </Typography>
            <CopyBlock
              text={JSON.stringify(
                {
                  mcpServers: {
                    trackcve: {
                      type: 'http',
                      url: MCP_URL,
                      headers: { Authorization: `Bearer ${created ?? ''}` },
                    },
                  },
                },
                null,
                2,
              )}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" onClick={() => setCreated(null)}>
            {t('Terminé')}
          </Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}
