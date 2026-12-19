import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ClientProvider, useClient } from '@/contexts/ClientContext';
import { ChatbotWidget } from './ChatbotWidget';

const db = vi.hoisted(() => ({ from: vi.fn(), auth: {
  getUser: vi.fn(), getSession: vi.fn(), onAuthStateChange: vi.fn(),
} }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: db }));
vi.mock('./ChatMessage', () => ({ ChatMessage: ({ message }: { message: { content: string } }) => <p>{message.content}</p> }));

const clients = [{ id: 'a', name: 'North Group' }, { id: 'b', name: 'North Snow' }];
let scope: ReturnType<typeof useClient>;
let userId = 'staff1';
let visible = clients;
const saved: { conversation_id: string; role: string; content: string }[] = [];
const send = vi.fn<typeof fetch>();
const scroll = HTMLElement.prototype.scrollIntoView;

function View() {
  scope = useClient();
  return <ChatbotWidget />;
}

beforeEach(() => {
  userId = 'staff1';
  visible = clients;
  saved.length = 0;
  sessionStorage.clear();
  localStorage.clear();
  vi.stubGlobal('fetch', send.mockReset());
  HTMLElement.prototype.scrollIntoView = vi.fn();
  db.auth.getUser.mockImplementation(async () => ({ data: { user: { id: userId } } }));
  db.auth.getSession.mockImplementation(async () => ({ data: { session: { user: { id: userId }, access_token: 'synthetic' } } }));
  db.auth.onAuthStateChange.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
  db.from.mockImplementation((table: string) => {
    const where: Record<string, string> = {};
    const builder = {
      eq(key: string, val: string) { where[key] = val; return this; },
      select() { return this; }, is() { return this; }, update() { return this; },
      insert(row: typeof saved[number]) { if (table === 'chat_messages') saved.push(row); return this; },
      maybeSingle: async () => ({ data: { role: 'fmm' } }),
      in: async () => ({ data: [] }),
      order: () => {
        if (table === 'clients') return { in: async () => ({ data: visible }) };
        if (table === 'chat_conversations') return { data: [{
          id: 'thread-' + where.client_id, client_id: where.client_id, user_id: userId,
          title: 'Review', auto_delete_at: '2027-01-01',
        }] };
        if (table === 'chat_messages') return { data: [{ role: 'assistant', content: 'Saved for ' + where.conversation_id }] };
        throw new Error(table);
      },
    };
    return builder;
  });
});

afterEach(() => {
  cleanup();
  HTMLElement.prototype.scrollIntoView = scroll;
  vi.unstubAllGlobals();
});

async function mount() {
  const view = render(<ClientProvider><View /></ClientProvider>);
  await waitFor(() => expect(scope.loading).toBe(false));
  return view;
}

function choose(id: string) {
  act(() => scope.setSelectedClient(scope.clients.find(c => c.id === id)!));
}

async function open(id: string) {
  fireEvent.click(screen.getByTitle(/Open SpearlanceAI/));
  await screen.findByText('Saved for thread-' + id);
  await waitFor(() => expect(screen.getByRole('textbox')).toBeEnabled());
}

function ask(text: string) {
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: text } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

it('isolates the active thread, composer and outgoing chat when switching similar clients', async () => {
  await mount();
  choose('a');
  await open('a');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'A only draft' } });
  choose('b');
  expect(screen.queryByText('Saved for thread-a')).toBeNull();
  expect(screen.queryByDisplayValue('A only draft')).toBeNull();
  await open('b');
  send.mockResolvedValue(new Response('data: {"choices":[{"delta":{"content":"Check B"}}]}\n'));
  ask('Which page?');
  await screen.findByText('Check B');
  const body = JSON.parse(String(send.mock.calls[0][1]?.body));
  expect(body).toMatchObject({ client_id: 'b', conversation_id: 'thread-b' });
  expect(JSON.stringify(body)).not.toContain('thread-a');
  expect(saved.map(row => [row.conversation_id, row.content])).toEqual([
    ['thread-b', 'Which page?'], ['thread-b', 'Check B'],
  ]);
});

it('cancels an open reply and discards late chunks after a switch', async () => {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  send.mockResolvedValue(new Response(new ReadableStream({ start(c) { stream = c; } })));
  await mount();
  choose('a');
  await open('a');
  ask('What matters today?');
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  const signal = send.mock.calls[0][1]?.signal;
  choose('b');
  expect(signal?.aborted).toBe(true);
  await open('b');
  await act(async () => {
    stream.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Late A"}}]}\n'));
    stream.close();
  });
  expect(screen.queryByText('Late A')).toBeNull();
  expect(saved.map(m => m.role)).toEqual(['user']);
});

it('isolates tab and staff selections, never confirms an arbitrary default or revoked ID', async () => {
  localStorage.setItem('selectedClientId', 'b');
  let view = await mount();
  expect(scope.selectionConfirmed).toBe(false);
  choose('b');
  const tabA = { ...sessionStorage };
  view.unmount();
  sessionStorage.clear();
  view = await mount();
  expect(scope.selectionConfirmed).toBe(false);
  choose('a');
  view.unmount();
  sessionStorage.clear();
  for (const [k, v] of Object.entries(tabA)) sessionStorage.setItem(k, v);
  view = await mount();
  expect(scope.selectedClient?.id).toBe('b');
  expect(scope.selectionConfirmed).toBe(true);
  visible = [clients[0]];
  await act(() => scope.refreshClients());
  expect(scope.selectedClient?.id).not.toBe('b');
  expect(scope.selectionConfirmed).toBe(false);
  view.unmount();
  userId = 'staff2';
  visible = clients;
  await mount();
  expect(scope.userId).toBe('staff2');
  expect(scope.selectionConfirmed).toBe(false);
});

it('waits for confirmation before loading history, then closes on sign-out', async () => {
  await mount();
  db.from.mockClear();
  fireEvent.click(screen.getByTitle(/Open SpearlanceAI/));
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(db.from).not.toHaveBeenCalledWith('chat_conversations');
  fireEvent.click(screen.getByRole('button', { name: 'Chat about North Group' }));
  await screen.findByText('Saved for thread-a');
  const authChange = db.auth.onAuthStateChange.mock.lastCall![0];
  act(() => authChange('SIGNED_OUT', null));
  expect(screen.queryByText('Saved for thread-a')).toBeNull();
  expect(scope.userId).toBeNull();
  expect(scope.isAdmin).toBe(false);
  expect(scope.selectionConfirmed).toBe(false);
});

it('does not reinstate the previous choice when a refresh completes late', async () => {
  await mount();
  choose('a');
  let finish!: () => void;
  db.auth.getUser.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ data: { user: { id: userId } } });
  }));
  const refresh = scope.refreshClients();
  choose('b');
  await act(async () => { finish(); await refresh; });
  expect(scope.selectedClient?.id).toBe('b');
  expect(scope.selectionConfirmed).toBe(true);
});
