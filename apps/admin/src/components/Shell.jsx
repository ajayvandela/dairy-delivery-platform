// Layout: a night-ink sidebar with the daily-operations pages, and the page on the right.
import { AppShell, Burger, Group, NavLink, Stack, Text, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { NavLink as RouterLink, Navigate, Outlet, useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  IconBottle, IconBuildingStore, IconGauge, IconGift, IconLogout, IconMotorbike, IconSettings, IconTruckLoading, IconUsers,
} from '@tabler/icons-react';
import { setSession, useSession } from '../lib/auth';
import { palette } from '../theme';

const PAGES = [
  { to: '/', label: 'Today', icon: IconGauge, end: true },
  { to: '/demand', label: 'Demand sheet', icon: IconTruckLoading },
  { to: '/customers', label: 'Customers', icon: IconUsers },
  { to: '/riders', label: 'Riders & routes', icon: IconMotorbike },
  { to: '/products', label: 'Products', icon: IconBuildingStore },
  { to: '/offers', label: 'Offers', icon: IconGift },
  { to: '/settings', label: 'Settings', icon: IconSettings },
];

export function Shell() {
  const session = useSession();
  const [opened, { toggle, close }] = useDisclosure();
  const location = useLocation();
  const qc = useQueryClient();
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;

  return (
    <AppShell
      navbar={{ width: 240, breakpoint: 'sm', collapsed: { mobile: !opened } }}
      header={{ height: { base: 56, sm: 0 } }}
      padding={{ base: 'md', md: 'xl' }}
    >
      <AppShell.Header hiddenFrom="sm" bg={palette.ink} withBorder={false}>
        <Group h="100%" px="md">
          <Burger opened={opened} onClick={toggle} color="white" size="sm" aria-label="Menu" />
          <Text ff="heading" fw={700} c="white">Worli Dairy</Text>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar bg={palette.ink} p="md" withBorder={false}>
        <Stack justify="space-between" h="100%">
          <div>
            <Group gap={10} mb="xl" mt="xs" visibleFrom="sm">
              <IconBottle color={palette.marigold} size={26} />
              <div>
                <Text ff="heading" fw={700} c="white" size="lg" lh={1.1}>Worli Dairy</Text>
                <Text size="xs" c="#A9B6CC">Operations</Text>
              </div>
            </Group>
            {PAGES.map((p) => (
              <NavLink
                key={p.to}
                component={RouterLink}
                to={p.to}
                end={p.end}
                label={p.label}
                leftSection={<p.icon size={20} stroke={1.6} />}
                onClick={close}
                c="#DDE4F0"
                styles={{ root: { borderRadius: 10, marginBottom: 2 }, label: { fontSize: 15 } }}
                active={p.end ? location.pathname === '/' : location.pathname.startsWith(p.to)}
                color="marigold"
                variant="filled"
              />
            ))}
          </div>
          <div>
            <Text size="xs" c="#A9B6CC" mb={6}>{session.user?.email}</Text>
            <UnstyledButton onClick={() => { setSession(null); qc.clear(); }} c="#DDE4F0" aria-label="Sign out">
              <Group gap={8}><IconLogout size={18} /><Text size="sm">Sign out</Text></Group>
            </UnstyledButton>
          </div>
        </Stack>
      </AppShell.Navbar>

      <AppShell.Main>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          <Outlet />
        </div>
      </AppShell.Main>
    </AppShell>
  );
}

// Page title row with an optional action on the right.
export function PageHeader({ title, subtitle, children }) {
  return (
    <Group justify="space-between" align="flex-end" mb="lg" wrap="wrap">
      <div>
        <Text component="h1" ff="heading" fw={700} fz={30} lh={1.15} m={0}>{title}</Text>
        {subtitle ? <Text c="dimmed" mt={4}>{subtitle}</Text> : null}
      </div>
      {children ? <Group gap="sm">{children}</Group> : null}
    </Group>
  );
}
