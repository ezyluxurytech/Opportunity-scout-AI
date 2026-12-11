import React, { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AccountRole, Conversation, Opportunity } from '../types';
import { ROUTES } from '../lib/constants';
import { isLiveSupabaseEnabled } from '../lib/supabase/client';
import { getAuthorizedAttachmentDownloadUrl, isUuid } from '../services/supabaseData';
import { BrandLogo } from '../components/BrandLogo';
import { SafeImage } from '../components/SafeImage';

interface MessagesPageProps {
  currentRole: AccountRole | null;
  conversations: Conversation[];
  activeConversationId: string;
  onSelectConversation: (id: string) => void;
  onSendMessage: (
    conversationId: string,
    text: string,
    attachment?: { fileName: string; file?: File | null }
  ) => Promise<void> | void;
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
  const liveSupabase = isLiveSupabaseEnabled();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const active: Conversation | undefined =
    conversations.find((c) => c.id === activeConversationId) ?? conversations[0];
  const [draft, setDraft] = useState('');
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadingAttachmentId, setDownloadingAttachmentId] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);

  const dashboardRoute =
    currentRole === 'admin'
      ? ROUTES.admin
      : currentRole === 'investor'
      ? ROUTES.investor
      : ROUTES.owner;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || sending) return;
    if (!draft.trim() && !attachmentFile) return;

    setSending(true);
    setDownloadError(null);
    const fileToUpload = attachmentFile;
    const textToSend = draft.trim() || `Shared attachment: ${fileToUpload?.name ?? 'document'}`;
    setDraft('');
    setAttachmentFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    try {
      await onSendMessage(
        active.id,
        textToSend,
        fileToUpload ? { fileName: fileToUpload.name, file: fileToUpload } : undefined
      );
    } finally {
      setSending(false);
    }
  };

  const handleDownloadAttachment = async (attachmentId: string, fallbackName: string) => {
    if (!isUuid(attachmentId) || downloadingAttachmentId) return;
    setDownloadingAttachmentId(attachmentId);
    setDownloadError(null);
    try {
      const { signedUrl, fileName } = await getAuthorizedAttachmentDownloadUrl(attachmentId);
      const anchor = document.createElement('a');
      anchor.href = signedUrl;
      anchor.download = fileName || fallbackName;
      anchor.rel = 'noopener noreferrer';
      anchor.target = '_blank';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch (err: unknown) {
      setDownloadError(
        err instanceof Error ? err.message : 'Unable to download this attachment right now.'
      );
    } finally {
      setDownloadingAttachmentId(null);
    }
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
          <div className="flex flex-col divide-y divide-light-outline-variant dark:divide-dark-outline-variant flex-1">
            {conversations.length === 0 ? (
              <div className="p-6 text-center flex flex-col items-center justify-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant flex-1">
                <span className="material-symbols-outlined text-[28px] opacity-70" aria-hidden="true">
                  forum
                </span>
                <p className="font-body text-label-lg text-light-on-surface dark:text-dark-on-surface">
                  No conversations yet
                </p>
                <p className="font-body text-body-sm">
                  Approved introductions and investor threads will appear here.
                </p>
              </div>
            ) : (
              conversations.map((conv) => {
                const isActive = active ? conv.id === active.id : false;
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
              })
            )}
          </div>
        </aside>

        {/* Center: Active Chat */}
        <section className="lg:col-span-6 flex flex-col justify-between bg-light-surface-container-lowest dark:bg-dark-surface-container">
          {active ? (
            <>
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
                {active.messages.length === 0 ? (
                  <div className="flex-1 flex items-center justify-center text-center text-body-sm text-light-on-surface-variant">
                    Send your first message to start this conversation.
                  </div>
                ) : (
                  active.messages.map((msg) => (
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
                        msg.attachmentId && liveSupabase ? (
                          <button
                            type="button"
                            disabled={downloadingAttachmentId === msg.attachmentId}
                            onClick={() => handleDownloadAttachment(msg.attachmentId!, msg.attachment!)}
                            className="mt-1.5 text-body-sm underline flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          >
                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">attach_file</span>
                            <span>
                              {downloadingAttachmentId === msg.attachmentId
                                ? 'Preparing download...'
                                : msg.attachment}
                            </span>
                          </button>
                        ) : (
                          <p className="mt-1.5 text-body-sm underline flex items-center gap-1">
                            <span className="material-symbols-outlined text-[15px]" aria-hidden="true">attach_file</span>
                            {msg.attachment}
                          </p>
                        )
                      )}
                      <p
                        className={`font-mono text-label-sm text-right mt-1 tabular-nums ${
                          msg.sender === 'me' ? 'text-light-on-primary-container' : 'text-light-on-surface-variant'
                        }`}
                      >
                        {msg.timestamp}
                      </p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSend} className="p-4 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-2">
                {downloadError && (
                  <div role="alert" className="bg-light-error-container text-light-on-error-container px-3 py-1.5 rounded text-body-sm">
                    {downloadError}
                  </div>
                )}
                {attachmentFile && (
                  <div className="flex items-center justify-between bg-light-surface-container-low dark:bg-dark-surface-container-low px-3 py-1.5 rounded text-body-sm">
                    <span className="truncate">
                      Attached: {attachmentFile.name} ({Math.max(1, Math.round(attachmentFile.size / 1024))} KB)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachmentFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="text-light-primary font-semibold cursor-pointer shrink-0 ml-2"
                    >
                      Remove
                    </button>
                  </div>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx"
                  className="hidden"
                  onChange={(e) => {
                    const selected = e.target.files?.[0] ?? null;
                    setAttachmentFile(selected);
                  }}
                />
                <div className="flex items-center gap-3">
                  <input
                    type="text"
                    value={draft}
                    disabled={sending}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Type a message..."
                    aria-label="Type a message"
                    className="flex-1 px-4 py-2.5 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant text-body-md text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline focus:border-light-primary focus:ring-1 focus:ring-light-primary outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Attach file"
                    disabled={sending}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-10 h-10 rounded-full hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low flex items-center justify-center text-light-on-surface-variant cursor-pointer disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">attach_file</span>
                  </button>
                  <button
                    type="submit"
                    aria-label="Send message"
                    disabled={sending}
                    className="w-10 h-10 rounded-full bg-light-primary text-light-on-primary hover:bg-light-primary-container flex items-center justify-center cursor-pointer disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">send</span>
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center gap-4">
              <div className="w-14 h-14 rounded-full bg-light-surface-container-low dark:bg-dark-surface-container-low flex items-center justify-center text-light-primary dark:text-dark-primary">
                <span className="material-symbols-outlined text-[28px]" aria-hidden="true">
                  chat_bubble_outline
                </span>
              </div>
              <div className="max-w-sm flex flex-col gap-1.5">
                <h2 className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface">
                  No Active Conversation
                </h2>
                <p className="font-body text-body-md text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Once an investor interest request is approved or you start a new thread, your private deal messages will appear here.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {opportunities.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowNewModal(true)}
                    className="px-4 py-2.5 rounded bg-light-primary text-light-on-primary text-label-lg cursor-pointer"
                  >
                    Start Conversation
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate(ROUTES.discover)}
                  className="px-4 py-2.5 rounded border border-light-outline-variant text-label-lg text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-low cursor-pointer"
                >
                  Explore Opportunities
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right: Opportunity Context */}
        <aside className="lg:col-span-3 border-l border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-low p-5 flex flex-col gap-4">
          {active ? (
            <>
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
                  onClick={() => navigate(`${ROUTES.opportunityDetails(active.opportunityId)}?tab=Documents`)}
                  className="w-full py-2.5 px-4 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container font-body text-label-lg cursor-pointer"
                >
                  Documents
                </button>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant">
              <span className="material-symbols-outlined text-[24px] opacity-70" aria-hidden="true">
                work_outline
              </span>
              <p className="font-body text-label-lg text-light-on-surface dark:text-dark-on-surface">
                Opportunity Context
              </p>
              <p className="font-body text-body-sm">
                Select a conversation to view its linked opportunity and confidential documents.
              </p>
            </div>
          )}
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
            {liveSupabase && (
              <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Private conversations open automatically once an Express Interest request is approved by the Opportunity Owner. Select an opportunity below to open its existing thread or submit an interest request.
              </p>
            )}
            <div className="flex flex-col divide-y divide-light-outline-variant">
              {opportunities.length === 0 ? (
                <p className="py-4 text-body-sm text-light-on-surface-variant">
                  No published opportunities are available to start a conversation yet.
                </p>
              ) : (
                opportunities.slice(0, 4).map((opp) => {
                  const existingConv = conversations.find((c) => c.opportunityId === opp.id);
                  return (
                    <button
                      key={opp.id}
                      type="button"
                      onClick={() => {
                        setShowNewModal(false);
                        if (existingConv) {
                          onSelectConversation(existingConv.id);
                        } else if (liveSupabase) {
                          navigate(ROUTES.opportunityDetails(opp.id));
                        } else {
                          onCreateConversation(opp);
                        }
                      }}
                      className="py-3 text-left flex items-center justify-between hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-low px-2 rounded cursor-pointer"
                    >
                      <div>
                        <p className="font-body text-label-lg">{opp.ownerName}</p>
                        <p className="font-body text-body-sm text-light-on-surface-variant">
                          {opp.title} · {opp.location}
                        </p>
                      </div>
                      <span className="text-label-sm text-light-primary font-semibold shrink-0 ml-2">
                        {existingConv ? 'Open Thread' : liveSupabase ? 'Express Interest →' : 'Message →'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
