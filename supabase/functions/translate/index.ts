import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const languageNames: Record<string, string> = {
  en: "English",
  es: "Spanish",
  fr: "French",
  pt: "Portuguese",
  ar: "Arabic",
  zh: "Simplified Chinese",
  hi: "Hindi",
  de: "German",
  ja: "Japanese",
  ko: "Korean",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { texts, language, context } = await req.json();

    // --- Strict input validation (public endpoint; protects cache + AI credits) ---
    const ALLOWED_LANGUAGES = Object.keys(languageNames);
    const ALLOWED_CONTEXTS = new Set(["ui", "company", "category", "mission", "problem", "solution"]);
    const MAX_TEXTS = 50;
    const MAX_TEXT_LEN = 500;

    if (!Array.isArray(texts) || texts.length === 0 || typeof language !== "string") {
      return new Response(
        JSON.stringify({ error: "Missing or invalid texts array or language" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!ALLOWED_LANGUAGES.includes(language)) {
      return new Response(
        JSON.stringify({ error: "Unsupported language" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (texts.length > MAX_TEXTS) {
      return new Response(
        JSON.stringify({ error: `Too many texts (max ${MAX_TEXTS})` }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    if (!texts.every((t) => typeof t === "string" && t.length > 0 && t.length <= MAX_TEXT_LEN)) {
      return new Response(
        JSON.stringify({ error: `Each text must be a non-empty string up to ${MAX_TEXT_LEN} chars` }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const safeContext = typeof context === "string" && ALLOWED_CONTEXTS.has(context) ? context : "ui";

    if (language === "en") {
      // Return original texts for English
      const results: Record<string, string> = {};
      texts.forEach((t: string) => { results[t] = t; });
      return new Response(JSON.stringify({ translations: results }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }


    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Check cache first
    const { data: cached } = await supabase
      .from("translations")
      .select("source_text, translated_text")
      .eq("language_code", language)
      .in("source_text", texts);

    const cachedMap: Record<string, string> = {};
    (cached || []).forEach((row: any) => {
      cachedMap[row.source_text] = row.translated_text;
    });

    const uncached = texts.filter((t: string) => !cachedMap[t]);

    if (uncached.length === 0) {
      return new Response(JSON.stringify({ translations: cachedMap }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Translate uncached texts using Lovable AI
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY is not configured");

    const langName = languageNames[language] || language;
    
    // Batch in groups of 20
    const batchSize = 20;
    const allTranslated: Record<string, string> = { ...cachedMap };

    for (let i = 0; i < uncached.length; i += batchSize) {
      const batch = uncached.slice(i, i + batchSize);
      const numberedTexts = batch.map((t: string, idx: number) => `${idx + 1}. ${t}`).join("\n");

      const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${LOVABLE_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash-lite",
          messages: [
            {
              role: "system",
              content: `You are a professional translator. Translate the following numbered texts from English to ${langName}. 
Context: These are ${safeContext} for a women's health technology (femtech) directory website.
Return one item per numbered text: "n" is the number of the text and "translation" is its ${langName} translation. Return every number exactly once.
Keep brand names, company names, URLs, and technical terms unchanged.
Be concise and natural in ${langName}.`,
            },
            {
              role: "user",
              content: numberedTexts,
            },
          ],
          tools: [
            {
              type: "function",
              function: {
                name: "return_translations",
                description: "Return the translation of each numbered text",
                parameters: {
                  type: "object",
                  properties: {
                    translations: {
                      type: "array",
                      description: "One entry per numbered input text",
                      items: {
                        type: "object",
                        properties: {
                          n: { type: "integer", description: "Number of the input text" },
                          translation: { type: "string", description: "Translated text" },
                        },
                        required: ["n", "translation"],
                        additionalProperties: false,
                      },
                    },
                  },
                  required: ["translations"],
                  additionalProperties: false,
                },
              },
            },
          ],
          tool_choice: { type: "function", function: { name: "return_translations" } },
        }),
      });

      if (!response.ok) {
        if (response.status === 429) {
          return new Response(JSON.stringify({ error: "Rate limited, try again later" }), {
            status: 429,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (response.status === 402) {
          return new Response(JSON.stringify({ error: "AI credits exhausted" }), {
            status: 402,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        const errText = await response.text();
        console.error("AI error:", response.status, errText);
        // Return original texts as fallback
        batch.forEach((t: string) => { allTranslated[t] = t; });
        continue;
      }

      const aiData = await response.json();
      const toolCall = aiData.choices?.[0]?.message?.tool_calls?.[0];
      
      if (toolCall?.function?.arguments) {
        try {
          const parsed = JSON.parse(toolCall.function.arguments);
          const items: unknown[] = Array.isArray(parsed.translations) ? parsed.translations : [];

          // Match each result to the text we sent by its number, never by the
          // English text the model echoes back (it often alters it).
          const resolved: Record<string, string> = {};
          for (const item of items) {
            const { n, translation } = (item ?? {}) as { n?: unknown; translation?: unknown };
            if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > batch.length) continue;
            if (typeof translation !== "string" || !translation.trim()) continue;
            resolved[batch[n - 1]] = translation;
          }

          // Cache under the exact text the site asks for, so the next visitor is served from the cache
          const rows = Object.entries(resolved).map(([source, translated]) => ({
            source_text: source,
            language_code: language,
            translated_text: translated,
            context: safeContext,
          }));

          if (rows.length > 0) {
            // Write in a fixed order and skip rows another visitor already cached:
            // concurrent requests then never wait on, or deadlock over, the same rows.
            rows.sort((a, b) => (a.source_text < b.source_text ? -1 : a.source_text > b.source_text ? 1 : 0));
            const { error: cacheError } = await supabase.from("translations").upsert(rows, {
              onConflict: "source_text,language_code",
              ignoreDuplicates: true,
            });
            if (cacheError) console.error("Translation cache write failed:", cacheError);
          }

          batch.forEach((source: string) => {
            allTranslated[source] = resolved[source] ?? source;
          });
        } catch (parseErr) {
          console.error("Parse error:", parseErr);
          batch.forEach((t: string) => { allTranslated[t] = t; });
        }
      } else {
        batch.forEach((t: string) => { allTranslated[t] = t; });
      }
    }

    return new Response(JSON.stringify({ translations: allTranslated }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("translate error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
