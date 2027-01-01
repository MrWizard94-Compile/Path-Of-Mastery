import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, Lock, Send, Trash2 } from 'lucide-react';
import type {
  AiProviderInfo,
  BuildMetrics,
  CalculationOptions,
  ChatMessage,
  Poe2Build,
} from '../types/poe2';
import { generateBuiltInChatInWorker } from '../engine/workerClient';
import { safeStorage } from '../lib/safeStorage';
import { RichText } from './RichText';

interface AiAdvisorViewProps {
  build: Poe2Build;
  metrics: BuildMetrics;
  calcOptions: CalculationOptions;
  providers: AiProviderInfo[];
  selectedProvider: AiProviderInfo['id'];
  onSelectProvider: (id: AiProviderInfo['id']) => void;
}

const QUICK_PROMPTS = [
  'How do I survive T15 Waystones and fix my Chaos Resistance?',
  'What are my top 3 highest-impact gear upgrades for my budget?',
  'Audit my Spirit reservation and Support Gem links.',
  'Which passive nodes should I respec for my playstyle?',
];

export function AiAdvisorView({
  build,
  metrics,
  calcOptions,
  providers,
  selectedProvider,
  onSelectProvider,
}: AiAdvisorViewProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeBuildIdRef = useRef(build.id);
  activeBuildIdRef.current = build.id;

  const storageKey = `pom_chat_${build.id}`;

  useEffect(() => {
    setLoadingHistory(true);
    try {
      const saved = safeStorage.getItem(storageKey);
      const parsed = saved ? (JSON.parse(saved) as ChatMessage[]) : [];
      setMessages(Array.isArray(parsed) ? parsed : []);
    } catch {
      setMessages([]);
    } finally {
      setLoadingHistory(false);
    }
  }, [storageKey]);

  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [messages.length]);

  const persistMessages = (next: ChatMessage[]) => {
    const trimmedList = next.slice(-40);
    setMessages(trimmedList);
    safeStorage.setItem(storageKey, JSON.stringify(trimmedList));
  };

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed) {
      setError('Enter a question for your build advisor.');
      return;
    }
    setError(null);
    setSending(true);

    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };

    try {
      let replyContent = '';
      let providerUsed = 'Path Of Mastery Built-in Theorycraft Engine (Client Worker)';

      if (selectedProvider === 'built-in') {
        replyContent = await generateBuiltInChatInWorker(build, trimmed, calcOptions);
      } else {
        try {
          const resp = await fetch('/api/ai/chat-external', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              build,
              metrics,
              history: messages.slice(-8),
              message: trimmed,
              providerId: selectedProvider,
            }),
          });
          const data = (await resp.json()) as {
            reply?: string;
            providerUsed?: string;
            error?: string;
          };
          if (!resp.ok || !data.reply) {
            throw new Error(data.error || 'External AI provider did not respond.');
          }
          replyContent = data.reply;
          providerUsed = data.providerUsed || selectedProvider;
        } catch {
          replyContent =
            (await generateBuiltInChatInWorker(build, trimmed, calcOptions)) +
            '\n\n*(Selected external AI provider did not respond; answered client-side with the Built-in PoE 2 Theorycraft Engine.)*';
        }
      }

      const assistantMsg: ChatMessage = {
        id: `msg-a-${Date.now() + 1}`,
        role: 'assistant',
        content: replyContent,
        providerUsed,
        timestamp: new Date().toISOString(),
      };

      const nextList = [...messages, userMsg, assistantMsg].slice(-40);
      safeStorage.setItem(storageKey, JSON.stringify(nextList));
      if (activeBuildIdRef.current === build.id) {
        setMessages(nextList);
        setInput('');
      }
    } catch (err) {
      if (activeBuildIdRef.current === build.id) {
        setError(err instanceof Error ? err.message : 'Unable to send message.');
      }
    } finally {
      if (activeBuildIdRef.current === build.id) {
        setSending(false);
      }
    }
  };

  const handleClearChat = () => {
    persistMessages([]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#F3EFE6]">AI Build Advisor</h1>
          <p className="mt-1 text-sm text-[#969187]">
            Grounded in <span className="text-[#DFB46B]">{build.characterName}</span>’s live gear, Spirit budget ({metrics.spiritReserved}/{metrics.spiritTotal}), and {build.playstyle.archetype} playstyle.
          </p>
        </div>

        <button
          type="button"
          onClick={handleClearChat}
          disabled={messages.length === 0}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-[#5C6275] bg-[#14161B] px-3.5 py-2 text-xs font-medium text-[#CFCBC1] hover:border-[#DFB46B] hover:text-[#F3EFE6] disabled:opacity-40 whitespace-nowrap shrink-0"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Clear Thread
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: AI Subscription Providers Panel (Zero API Key Inputs in UI) */}
        <aside className="rounded-lg border border-[#343946] bg-[#14161B] p-5 xl:col-span-4">
          <h2 className="font-display text-base font-semibold text-[#F3EFE6]">AI Subscription Provider</h2>
          <p className="mt-1 text-xs text-[#969187]">
            Route analysis to your own AI subscription via server environment variables — zero vendor lock-in.
          </p>

          <div className="mt-4 space-y-2" role="radiogroup" aria-label="Select AI Provider">
            {providers.map((provider) => {
              const active = selectedProvider === provider.id;
              return (
                <button
                  key={provider.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={!provider.configured}
                  onClick={() => onSelectProvider(provider.id)}
                  className={`min-h-[52px] w-full rounded-md border px-3.5 py-3 text-left transition-colors ${
                    active
                      ? 'border-[#DFB46B] bg-[#1C1A15]'
                      : provider.configured
                        ? 'border-[#5C6275] bg-[#101217] hover:border-[#DFB46B]'
                        : 'border-[#2D323E] bg-[#0F1115] opacity-70 cursor-not-allowed'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[#F3EFE6]">{provider.label}</span>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                        provider.configured ? 'text-[#5CC08C]' : 'text-[#969187]'
                      }`}
                    >
                      {provider.configured ? (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Lock className="h-3 w-3" aria-hidden="true" />
                      )}
                      {provider.configured ? 'Ready' : 'Env Required'}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-[#969187]">
                    {provider.model} · {provider.envVarHint}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-5 border-t border-[#232730] pt-4 text-xs text-[#969187]">
            <p className="font-medium text-[#CFCBC1]">Bring Your Own Subscription</p>
            <p className="mt-1 leading-relaxed">
              Configure <span className="font-mono text-[#E6E2D8]">OPENAI_API_KEY</span>,{' '}
              <span className="font-mono text-[#E6E2D8]">ANTHROPIC_API_KEY</span>,{' '}
              <span className="font-mono text-[#E6E2D8]">OPENROUTER_API_KEY</span>, or{' '}
              <span className="font-mono text-[#E6E2D8]">OLLAMA_BASE_URL</span> in your server secrets. Keys stay strictly server-side and are never entered in the browser.
            </p>
          </div>
        </aside>

        {/* Right: Chat Thread + Quick Prompts */}
        <section className="flex h-[560px] flex-col rounded-lg border border-[#343946] bg-[#14161B] xl:col-span-8">
          <div ref={scrollContainerRef} className="flex-1 space-y-4 overflow-y-auto p-5">
            {loadingHistory ? (
              <p className="text-sm text-[#8E897F]">Loading conversation...</p>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <Bot className="h-9 w-9 text-[#525663]" aria-hidden="true" />
                <h2 className="mt-3 font-display text-lg font-semibold text-[#E6E2D8]">
                  Ask About {build.characterName}
                </h2>
                <p className="mt-1.5 max-w-md text-sm text-[#969187]">
                  Discuss crafting targets, Support Gem conflicts, Spirit allocation, or Weapon Set II bossing strategies.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-lg px-4 py-3 text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#232018] text-[#F5E6C8] border border-[#5C4E32]'
                        : 'bg-[#101217] text-[#DFDBD2] border border-[#343946]'
                    }`}
                  >
                    <RichText text={msg.content} />
                  </div>
                  <div className="mt-1 px-1 text-[11px] text-[#8E897F]">
                    {msg.role === 'user' ? 'You' : msg.providerUsed || 'Advisor'}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Quick Prompt Bar */}
          <div className="border-t border-[#232730] bg-[#111318] px-4 py-2.5">
            <div className="flex flex-wrap gap-2">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={sending}
                  onClick={() => sendMessage(q)}
                  className="min-h-[38px] rounded border border-[#5C6275] bg-[#181B22] px-2.5 py-1 text-left text-xs text-[#D8D3C8] transition-colors hover:border-[#DFB46B] hover:text-[#F3EFE6] disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* Message Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="border-t border-[#272B35] p-4"
          >
            {error && (
              <p role="alert" className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#F09199]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {error}
              </p>
            )}
            <div className="flex items-center gap-3">
              <label htmlFor="advisor-chat-input" className="sr-only">
                Ask your build advisor
              </label>
              <input
                id="advisor-chat-input"
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Ask about ${build.characterName}'s gear, tree, or PoE 2 mechanics...`}
                className="min-h-[44px] flex-1 rounded-md border border-[#5C6275] bg-[#0D0E11] px-3.5 py-2.5 text-sm text-[#E6E2D8] placeholder-[#7B7F8D] focus:border-[#DFB46B] focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-md bg-[#C89B54] px-4 py-2.5 text-sm font-semibold text-[#0D0E11] transition-colors hover:bg-[#DFB46B] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                {sending ? 'Thinking...' : 'Send'}
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
