import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MessagesPageV2 } from '../components/AppWidgets.jsx';

const pageProps = {
  conversationId: '', draftMessage: '', currentUser: { name: 'Tester' },
  setConversationId: vi.fn(), setDraftMessage: vi.fn(), sendMessage: vi.fn(),
  onArchiveConversation: vi.fn(), onCreateConversation: vi.fn(), onDeleteConversation: vi.fn(),
  onOpenSalesOrder: vi.fn(), onOpenCredit: vi.fn(), onOpenSupportTicket: vi.fn(), onOpenCustomer: vi.fn(),
};

it('selects the linked support conversation by stable identity despite identical titles', () => {
  const select = vi.fn();
  const { container } = render(<MessagesPageV2
    {...pageProps}
    conversations={[
      { id: 'thread-other', title: 'Support', person: 'Agent', messages: [] },
      { id: 'thread-ticket', title: 'Support', person: 'Agent', ticketId: 'ticket-42', messages: [] },
    ]}
    conversationId="thread-other" setConversationId={select}
    canManage={false}
  />);
  const linked = container.querySelector('.conversation-row[data-conversation-id="thread-ticket"]');
  expect(linked).not.toBeNull();
  fireEvent.click(linked);
  expect(select).toHaveBeenCalledWith('thread-ticket');
  expect(container.querySelectorAll('.conversation-row')).toHaveLength(2);
});

it('finds a colleague beyond the first twelve and uses their account ID for a direct chat', () => {
  const create = vi.fn();
  const participants = Array.from({ length: 14 }, (_, i) => ({ id: `account-${i}`, name: `Colleague ${i}` }));
  render(<MessagesPageV2 {...pageProps} conversations={[]} participants={participants} contextOptions={[]}
    onCreateConversation={create} />);
  fireEvent.click(screen.getByRole('button', { name: 'Yeni' }));
  const submit = screen.getByRole('button', { name: 'Yarat' });
  expect(submit).toBeDisabled();
  const search = screen.getByRole('textbox', { name: 'İştirakçı axtar' });
  fireEvent.change(search, { target: { value: 'Colleague 13' } });
  fireEvent.click(screen.getByRole('button', { name: 'Colleague 13' }));
  fireEvent.change(search, { target: { value: 'Colleague 12' } });
  fireEvent.click(screen.getByRole('button', { name: 'Colleague 12' }));
  fireEvent.click(submit);
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ type: 'direct', participantIds: ['account-12'] }));
});
