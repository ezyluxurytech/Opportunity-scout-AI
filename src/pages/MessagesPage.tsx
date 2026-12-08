import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AccountRole, Conversation, Opportunity } from '../types';
import { ROUTES } from '../lib/constants';
import { BrandLogo } from '../components/BrandLogo';
import { SafeImage } from '../components/SafeImage';

interface MessagesPageProps {
  currentRole: AccountRole | null;
  conversations: Conversation[];
  activeConversationId: string;
  onSelectConversation: (id: string) => void;
  onSendMessage: (conversationId: string, text: string, attachment?: string) => void;
  opportunities: Opportunity[];
  onCreateConversation: (opp: Opportunity) => void;
}

export const MessagesPage: React.FC<MessagesPageProps> = ({
  currentRole,
  conversations,
  activeConversationId,
  onSelectConversation,
  onSendMessage,
  opportunities,
  onCreateConversation,
}) => {
  const navigate = useNavigate();
  const active = conversations.find((c) => c.id === activeConversationId) ?? conversations[0];
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);

  const dashboardRoute =
    currentRole === 'admin'
      ? ROUTES.admin
      : currentRole === 'investor'
      ? ROUTES.investor
      : currentRole === 'scout'
      ? ROUTES.scout
      : ROUTES.owner;

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() && !attachment) return;
    onSendMessage(active.id, draft.trim() || `Shared attachment: ${attachment}`, attachment ?? undefined);
    setDraft('');
    setAttachment(null);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 md:p-6 bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      <div className="max-w-6xl w-full flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-4">
          <Link to={ROUTES.home}>
            <BrandLogo variant="light" size="sm" />
          </Link>
          <span className="text-light-outline-variant">|</span>
          <button
            type="button"
            onClick={() => navigate(dashboardRoute)}
            className="inline-flex items-center gap-1.5 text-label-lg text-light-primary dark:text-dark-primary hover:underline cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_back</span>
            Back to Workspace
          </button>
        </div>
        <span className="font-headline text-title-md text-light-on-surface dark:text-dark-on-surface">
          Connections &amp; Messaging
        </span>
      </div>

      <main className="max-w-6xl w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant rounded-lg overflow-hidden shadow-sm grid grid-cols-1 lg:grid-cols-12 min-h-[620px]">
        {/* Left: Conversations List */}
        <aside className="lg:col-span-3 border-r border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low flex flex-col">
          <header className="p-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
            <h1 className="font-body text-title-lg text-light-on-surface dark:text-dark-on-surface">Conversations</h1>
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              aria-label="New conversation"
              className="w-8 h-8 rounded-full hover:bg-light-surface-container flex items-center justify-center text-light-on-surface dark:text-dark-on-surface cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">add</span>
            </button>
          </header>
          <div className="flex flex-col divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
            {conversations.map((conv) => {
              const isActive = conv.id === active.id;
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => onSelectConversation(conv.id)}
                  className={`p-4 text-left flex items-center gap-3 transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container font-semibold'
                      : 'hover:bg-light-surface-container dark:hover:bg-dark-surface-container-high'
                  }`}
                >
                  {conv.partnerAvatar ? (
                    <SafeImage
                      src={conv.partnerAvatar}
                      alt={conv.partnerName}
                      className="w-10 h-10 rounded-full object-cover shrink-0 border border-light-outline-variant"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-light-secondary-container text-light-on-secondary-container flex items-center justify-center font-body text-label-lg shrink-0">
                      {conv.partnerInitials || conv.partnerName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-body text-label-lg text-light-on-surface dark:text-dark-on-surface truncate">
                      {conv.partnerName}
                    </p>
                    <p
                      className={`font-body text-body-sm ${
                        conv.online ? 'text-success font-medium' : 'text-light-on-surface-variant'
                      }`}
                    >
                      {conv.online ? 'Online' : conv.lastSeen}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center: Active Chat */}
        <section className="lg:col-span-6 flex flex-col justify-between bg-light-surface-container-lowest dark:bg-dark-surface-container">
          <header className="p-4 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center gap-3">
            {active.partnerAvatar ? (
              <SafeImage
                src={active.partnerAvatar}
                alt={active.partnerName}
                className="w-10 h-10 rounded-full object-cover border border-light-outline-variant"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-light-secondary-container text-light-on-secondary-container flex items-center justify-center font-body text-label-lg">
                {active.partnerInitials || active.partnerName.slice(0, 2).toUpperCase()}
              </div>
            )}
            <div>
              <h2 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
                {active.partnerName}
              </h2>
              <p className={`font-body text-body-sm ${active.online ? 'text-success' : 'text-light-on-surface-variant'}`}>
                {active.online ? 'Online' : `Last active ${active.lastSeen}`}
              </p>
            </div>
          </header>

          <div className="flex-1 p-6 flex flex-col gap-4 overflow-y-auto max-h-[440px]">
            {active.messages.map((msg) => (
              <div
                key={msg.id}
                className={`max-w-md rounded-lg px-4 py-3 ${
                  msg.sender === 'me'
                    ? 'self-end bg-light-primary text-light-on-primary'
                    : 'self-start bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant text-light-on-surface dark:text-dark-on-surface'
                }`}
              >
                <p className="font-body text-body-md">{msg.text}</p>
                {msg.attachment && (
                  <p className="mt-1.5 text-body-sm underline flex items-center gap-1">
                    <span className="material-symbols-outlined text-[15px]">attach_file</span>
                    {msg.attachment}
                  </p>
                )}
                <p
                  className={`font-mono text-label-sm text-right mt-1 tabular-nums ${
                    msg.sender === 'me' ? 'text-light-on-primary-container' : 'text-light-on-surface-variant'
                  }`}
                >
                  {msg.timestamp}
                </p>
              </div>
            ))}
          </div>

          <form onSubmit={handleSend} className="p-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
            {attachment && (
              <div className="flex items-center justify-between bg-light-surface-container-low px-3 py-1.5 rounded text-body-sm">
                <span>Attached: {attachment}</span>
                <button type="button" onClick={() => setAttachment(null)} className="text-light-primary font-semibold cursor-pointer">
                  Remove
                </button>
              </div>
            )}
            <div className="flex items-center gap-3">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Type a message..."
                aria-label="Type a message"
                className="flex-1 px-4 py-2.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
              />
              <button
                type="button"
                aria-label="Attach file"
                onClick={() => setAttachment('Investment_Terms_Draft.pdf')}
                className="w-10 h-10 rounded-full hover:bg-light-surface-container-low flex items-center justify-center text-light-on-surface-variant cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">attach_file</span>
              </button>
              <button
                type="submit"
                aria-label="Send message"
                className="w-10 h-10 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">send</span>
              </button>
            </div>
          </form>
        </section>

        {/* Right: Opportunity Context */}
        <aside className="lg:col-span-3 border-l border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5 flex flex-col gap-4">
          <SafeImage
            src={active.opportunityImage}
            alt={active.opportunityTitle}
            fallbackTitle={active.opportunityTitle}
            className="w-full h-36 object-cover rounded-md border border-light-outline-variant"
          />
          <div>
            <h3 className="font-body text-title-md text-light-on-surface dark:text-dark-on-surface">
              {active.opportunityTitle}
            </h3>
            <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {active.partnerName}
            </p>
          </div>
          <div className="flex flex-col gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => navigate(ROUTES.opportunityDetails(active.opportunityId))}
              className="w-full py-2.5 px-4 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container font-body text-label-lg cursor-pointer"
            >
              View Opportunity
            </button>
            <button
              type="button"
              onClick={() => navigate(ROUTES.opportunityDetails(active.opportunityId))}
              className="w-full py-2.5 px-4 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container font-body text-label-lg cursor-pointer"
            >
              Documents
            </button>
          </div>
        </aside>
      </main>

      {showNewModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant rounded-lg p-6 shadow-lg flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-headline-sm">Start New Conversation</h2>
              <button type="button" onClick={() => setShowNewModal(false)} className="w-8 h-8 rounded-full hover:bg-light-surface-container-low flex items-center justify-center cursor-pointer">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="flex flex-col divide-y divide-light-outline-variant">
              {opportunities.slice(0, 4).map((opp) => (
                <button
                  key={opp.id}
                  type="button"
                  onClick={() => {
                    onCreateConversation(opp);
                    setShowNewModal(false);
                  }}
                  className="py-3 text-left flex items-center justify-between hover:bg-light-surface-container-low px-2 rounded cursor-pointer"
                >
                  <div>
                    <p className="font-body text-label-lg">{opp.ownerName}</p>
                    <p className="font-body text-body-sm text-light-on-surface-variant">{opp.title} · {opp.location}</p>
                  </div>
                  <span className="material-symbols-outlined text-[18px] text-light-primary">arrow_forward</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
