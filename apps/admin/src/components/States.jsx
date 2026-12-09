import { Alert, Button, Center, Loader } from '@mantine/core';

export function LoadingState() {
  return <Center h={240}><Loader color="ink" /></Center>;
}

export function ErrorState({ error, onRetry }) {
  return (
    <Alert color="chilli" title="Couldn't load this" mt="md">
      {error?.message}
      {onRetry ? <div><Button size="xs" variant="white" color="chilli" mt="sm" onClick={onRetry}>Try again</Button></div> : null}
    </Alert>
  );
}
