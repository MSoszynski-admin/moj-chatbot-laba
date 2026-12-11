import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  safeValidateUIMessages,
  streamText,
  toUIMessageStream,
  type UIMessage,
  type UIMessageChunk,
} from "ai";
import { conversationExists, createConversation, messageText, saveExchange } from "@/lib/conversations";
import { searchChunks } from "@/lib/knowledge";
import { ensureProfileName, profileInstructions, saveProfile, type Profile } from "@/lib/profile";
import { getAuth, unauthorized } from "@/lib/supabase-server";
import { CHAT_SYSTEM_PROMPT } from "@/lib/studio-nova";
import { describeProviderError } from "@/lib/provider-errors";
import { checkOutput, logSecurityEvent, validateUserMessage } from "@/lib/security";
import { checkUsage, recordTokens } from "@/lib/usage";
import {
  DEFAULT_AGENT_MODEL,
  IMAGE_MODEL_ID,
  MAX_STEPS,
  MAX_TOOL_CALLS,
  TASK_TIMEOUT_MS,
  TOOL_INSTRUCTIONS,
  TOOL_TIMEOUT_MS,
  createAgentTools,
  type AgentMetadata,
} from "@/lib/agent-tools";

// Wyszukiwanie, generowanie obrazu i zadania wielokrokowe trwają dłużej niż zwykła odpowiedź.
export const maxDuration = 60;

const ALLOWED_IMAGES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_DATA_URL = 4_000_000; // ok. 3 MB pliku po zakodowaniu base64

export async function POST(req: Request) {
  const startedAt = Date.now();
  // 1. Najpierw zalogowana osoba (sesja sprawdzona na serwerze). Bez niej nie dotykamy bazy ani modelu.
  const auth = await getAuth();
  if (!auth) return unauthorized();

  // 2. Limity użycia (lekcja 10): 50 wywołań na godzinę i dzienny budżet tokenów, zanim cokolwiek trafi do modelu.
  //    Odrzucona potem przez walidację wiadomość też się liczy: próba ataku zużywa limit.
  const grant = await checkUsage(auth, "czat");
  if (!grant.ok) return new Response(grant.message, { status: grant.status });

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  // Agent potrzebuje modelu z wyszukiwaniem Google i rozumieniem obrazów.
  // Można go zmienić zmienną OPENROUTER_AGENT_MODEL, bez zmiany kodu.
  const modelId = process.env.OPENROUTER_AGENT_MODEL?.trim() || DEFAULT_AGENT_MODEL;

  if (!apiKey) {
    return new Response(
      "Chatbot nie jest skonfigurowany. Uzupełnij OPENROUTER_API_KEY w pliku .env.local, a potem uruchom serwer ponownie.",
      { status: 503 },
    );
  }

  const body = await req.json().catch(() => null);
  const validation = await safeValidateUIMessages<UIMessage<AgentMetadata>>({
    messages: body?.messages,
  });

  if (!validation.success) {
    return new Response("Nieprawidłowe dane rozmowy.", { status: 400 });
  }

  const messages = validation.data;

  // Przeglądarka może przysłać tylko wiadomości użytkownika i wcześniejsze
  // odpowiedzi asystenta. Instrukcję systemową ustawia wyłącznie serwer.
  if (messages.some((m) => m.role !== "user" && m.role !== "assistant")) {
    return new Response("Nieprawidłowe dane rozmowy.", { status: 400 });
  }

  // Zdjęcia: tylko jpg, png, webp, tylko jako data URL i z limitem rozmiaru.
  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type !== "file") continue;
      if (message.role !== "user" || !ALLOWED_IMAGES.includes(part.mediaType)) {
        return new Response("Można dodać tylko zdjęcie jpg, png albo webp.", { status: 400 });
      }
      if (!part.url.startsWith("data:") || part.url.length > MAX_IMAGE_DATA_URL) {
        return new Response("Zdjęcie jest za duże albo ma zły format.", { status: 400 });
      }
    }
  }

  const lastMessage = messages.at(-1);
  const hasContent = lastMessage?.parts.some(
    (part) => (part.type === "text" && part.text.trim() !== "") || part.type === "file",
  );

  if (lastMessage?.role !== "user" || !hasContent) {
    return new Response("Wiadomość nie może być pusta.", { status: 400 });
  }

  // Walidacja wejścia (lekcja 10): długość i typowe próby manipulacji w ostatniej wiadomości.
  const lastHasImage = lastMessage.parts.some((part) => part.type === "file");
  const verdict = validateUserMessage(messageText(lastMessage), lastHasImage);
  if (!verdict.ok) {
    await logSecurityEvent(auth, "odrzucone wejście", verdict.reason);
    return new Response(verdict.message, { status: 400 });
  }
  // Wcześniejsze wiadomości, które nie przechodzą walidacji, zostają w oknie rozmowy,
  // ale nie trafiają do modelu.
  const safeMessages = messages.filter(
    (message) => message.role !== "user" || message === lastMessage || validateUserMessage(messageText(message), true).ok,
  );

  // Limit kroków: domyślnie MAX_STEPS. Do pokazania hamulca można go tylko zmniejszyć (np. ?limit=2 w adresie czatu).
  const requestedLimit = Number(body?.stepLimit);
  const stepLimit =
    Number.isInteger(requestedLimit) && requestedLimit >= 1 && requestedLimit < MAX_STEPS ? requestedLimit : MAX_STEPS;

  // 2. Baza jako zalogowana osoba (RLS): jej profil i jej rozmowa.
  //    Cudzy numer rozmowy wygląda jak nieistniejący, więc powstaje nowa rozmowa tej osoby.
  //    Gdy baza nie działa, czat odpowiada dalej, tylko bez pamięci.
  const userText = messageText(lastMessage);
  let profile: Profile | null = null;
  let conversationId: number | undefined;
  try {
    profile = await ensureProfileName(auth);
  } catch (error) {
    console.error("Nie udało się wczytać profilu:", error);
  }
  try {
    const fromClient = Number(body?.conversationId);
    if (Number.isInteger(fromClient) && fromClient > 0 && (await conversationExists(auth.db, fromClient))) {
      conversationId = fromClient;
    } else if (userText) {
      conversationId = await createConversation(auth.db, userText);
    }
  } catch (error) {
    console.error("Nie udało się ustalić rozmowy:", error);
  }

  const openrouter = createOpenRouter({ apiKey });
  const tools = createAgentTools({
    openrouter,
    searchModel: openrouter.chat(modelId),
    imageModel: openrouter.imageModel(IMAGE_MODEL_ID),
    modelId,
    stepLimit,
    database: {
      searchKnowledge: (pytanie) => searchChunks(auth.db, pytanie),
      saveProfile: (imie, preferencje) => saveProfile(auth, imie, preferencje),
      // Notatki: połączenie zalogowanej osoby (RLS „tylko własne wiersze”), nigdy klucz secret.
      saveNote: async (tresc) => {
        const { error } = await auth.db.from("notes").insert({ content: tresc });
        if (error) throw error;
      },
      listNotes: async () => {
        const { data, error } = await auth.db.from("notes").select("content, created_at").order("created_at").limit(50);
        if (error) throw error;
        return (data ?? []).map((row) => ({
          tresc: row.content as string,
          zapisano: new Date(row.created_at as string).toLocaleString("pl-PL", { timeZone: "Europe/Warsaw" }),
        }));
      },
      // Filtr wyjścia działa też na zapisach narzędzi: znacznik ani fragment instrukcji nie trafią do bazy.
      guardText: async (tekst) => {
        const check = checkOutput(tekst);
        if (check.ok) return null;
        await logSecurityEvent(auth, "zatrzymany zapis", check.reason);
        return "Tej treści nie mogę zapisać.";
      },
      // Obraz z narzędzia agenta to osobne płatne wywołanie, więc też przechodzi przez limit.
      beforePaidCall: async () => {
        const image = await checkUsage(auth, "obraz");
        if (!image.ok) return image.message;
        await recordTokens(image.usageId, IMAGE_MODEL_ID, undefined);
        return null;
      },
    },
  });

  // 3. Pętla ReAct: model myśli, używa narzędzia, czyta wynik i decyduje, co dalej.
  //    Hamulce: limit kroków, limit wywołań narzędzi, limit czasu zadania i pojedynczego narzędzia.
  const result = streamText({
    model: openrouter.chat(modelId),
    instructions: `${CHAT_SYSTEM_PROMPT}\n\n${TOOL_INSTRUCTIONS}\n\n${profileInstructions(profile)}`,
    messages: await convertToModelMessages(safeMessages, { tools, ignoreIncompleteToolCalls: true }),
    tools,
    stopWhen: [
      isStepCount(stepLimit),
      ({ steps }) => steps.reduce((sum, step) => sum + step.toolCalls.length, 0) >= MAX_TOOL_CALLS,
    ],
    timeout: {
      totalMs: TASK_TIMEOUT_MS,
      toolMs: TOOL_TIMEOUT_MS,
      // Wyszukiwanie i obraz to osobne wywołania modelu, potrzebują więcej czasu.
      tools: { wyszukiwanieMs: 30_000, generujObrazMs: 45_000 },
    },
  });

  // Odpowiedź ma powstać do końca (i zapisać się w bazie), nawet gdy ktoś w trakcie odświeży stronę.
  result.consumeStream();

  let steps = 0;
  let toolCalls = 0;

  // 4. Filtr wyjścia (lekcja 10): zbieramy całą odpowiedź, sprawdzamy ją i dopiero wtedy wysyłamy.
  //    Odpowiedź pojawia się w całości, bez pisania na żywo: to świadoma decyzja. Niedozwolony tekst
  //    nie trafia ani na ekran, ani do historii rozmowy w bazie.
  const uiStream = toUIMessageStream<typeof tools, UIMessage<AgentMetadata>>({
    stream: result.stream,
    tools,
    sendSources: true,
    onError: describeProviderError,
    messageMetadata: ({ part }) => {
      if (part.type === "start") return { conversationId, stepLimit };
      if (part.type === "tool-call") toolCalls += 1;
      if (part.type === "finish-step") {
        steps += 1;
        return { model: part.response.modelId };
      }
      if (part.type === "finish") {
        return {
          conversationId,
          steps,
          toolCalls,
          stepLimit,
          durationMs: Date.now() - startedAt,
          fetchedAt: new Date().toLocaleString("pl-PL", {
            timeZone: "Europe/Warsaw",
            dateStyle: "short",
            timeStyle: "short",
          }),
          // Ostatni krok zakończył się prośbą o narzędzie, czyli zabrakło kroków albo wywołań.
          stoppedAtLimit: part.finishReason === "tool-calls",
        };
      }
    },
  });

  const chunks: UIMessageChunk[] = [];
  const reader = uiStream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value as UIMessageChunk);
  }

  let assistantText = chunks
    .map((chunk) => (chunk.type === "text-delta" ? chunk.delta : ""))
    .join("")
    .trim();
  let outgoing = chunks;
  const outputCheck = checkOutput(assistantText);
  if (!outputCheck.ok) {
    await logSecurityEvent(auth, "zatrzymana odpowiedź", outputCheck.reason);
    assistantText = outputCheck.message;
    // Zostają tylko informacje o odpowiedzi (numer rozmowy, model, czas), bez treści, narzędzi i źródeł.
    const keep = new Set(["start", "finish", "message-metadata"]);
    outgoing = [
      ...chunks.filter((chunk) => chunk.type === "start"),
      { type: "text-start", id: "filtr" },
      { type: "text-delta", id: "filtr", delta: outputCheck.message },
      { type: "text-end", id: "filtr" },
      ...chunks.filter((chunk) => keep.has(chunk.type) && chunk.type !== "start"),
    ];
  }

  // 5. Zapis do bazy i tokeny: raz, po zakończeniu całej odpowiedzi.
  if (conversationId && userText) {
    try {
      await saveExchange(auth.db, conversationId, userText, assistantText || "(agent nie odpowiedział tekstem)");
    } catch (error) {
      console.error("Nie udało się zapisać wiadomości:", error);
    }
  }
  try {
    await recordTokens(grant.usageId, modelId, await result.totalUsage);
  } catch (error) {
    console.error("Nie udało się odczytać użycia tokenów:", error);
  }

  return createUIMessageStreamResponse({
    stream: new ReadableStream<UIMessageChunk>({
      start(controller) {
        for (const chunk of outgoing) controller.enqueue(chunk);
        controller.close();
      },
    }),
  });
}
