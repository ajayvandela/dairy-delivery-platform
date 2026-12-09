import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { Alert, Button, Center, Group, Paper, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import { IconBottle } from '@tabler/icons-react';
import { api } from '../lib/api';
import { setSession, useSession } from '../lib/auth';
import { palette } from '../theme';

export default function Login() {
  const session = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  if (session) return <Navigate to={location.state?.from || '/'} replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api('/auth/admin/login', { method: 'POST', body: { email, password } });
      setSession(r);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Center mih="100vh" bg={palette.ink} p="md">
      <Paper component="form" onSubmit={submit} w={380} maw="100%" p="xl" radius={20}>
        <Group gap={10} mb="lg">
          <IconBottle color={palette.marigold} size={30} />
          <div>
            <Text ff="heading" fw={700} fz={22} lh={1.1}>Worli Dairy</Text>
            <Text size="sm" c="dimmed">Operations sign in</Text>
          </div>
        </Group>
        <Stack>
          <TextInput label="Email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} />
          <PasswordInput label="Password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.currentTarget.value)} />
          {error ? <Alert color="chilli" variant="light">{error}</Alert> : null}
          <Button type="submit" loading={busy} size="md">Sign in</Button>
        </Stack>
      </Paper>
    </Center>
  );
}
