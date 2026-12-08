import * as Speech from "expo-speech";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { ApiError, MAX_TEXT_LENGTH, translateText, type Language } from "@/lib/translate";

export default function Index() {
  const [from, setFrom] = useState<Language>("en");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  useSpeechRecognitionEvent("result", (event) => {
    const transcript = event.results[0]?.transcript;
    if (transcript) {
      setInput(transcript.slice(0, MAX_TEXT_LENGTH));
    }
  });

  useSpeechRecognitionEvent("end", () => setListening(false));

  useSpeechRecognitionEvent("error", (event) => {
    setListening(false);
    setError(
      event.error === "not-allowed"
        ? "Microphone permission is required to use speech."
        : event.message || "Speech recognition failed. Please try again.",
    );
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
      try {
        ExpoSpeechRecognitionModule.stop();
      } catch {
        // Recognition may not be running; nothing to clean up.
      }
      Speech.stop().catch(() => {});
    };
  }, []);

  const speak = useCallback((text: string, language: Language) => {
    if (!text) return;
    Speech.stop()
      .catch(() => {})
      .finally(() => {
        Speech.speak(text, { language: language === "en" ? "en-US" : "ny" });
      });
  }, []);

  const startListening = async () => {
    if (listening || busy) return;
    setError(null);

    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) {
        setError("Microphone permission is required to use speech.");
        return;
      }

      setListening(true);
      ExpoSpeechRecognitionModule.start({
        lang: from === "en" ? "en-US" : "ny-MW",
        interimResults: true,
        continuous: false,
      });
    } catch {
      setListening(false);
      setError("Could not start speech recognition. Please try typing instead.");
    }
  };

  const translate = async () => {
    if (busy) return;

    const text = input.trim();
    if (!text) return;

    setError(null);
    setOutput("");

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);

    try {
      const translation = await translateText({ text, from, signal: controller.signal });
      if (controller.signal.aborted || !mountedRef.current) return;

      setOutput(translation);
      speak(translation, from === "en" ? "ny" : "en");
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "aborted") return;
      if (!mountedRef.current) return;

      setError(
        caught instanceof ApiError
          ? caught.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        if (mountedRef.current) setBusy(false);
      }
    }
  };

  const swap = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);

    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // Not running.
    }
    Speech.stop().catch(() => {});

    setListening(false);
    setFrom((current) => (current === "en" ? "ny" : "en"));
    setInput("");
    setOutput("");
    setError(null);
  };

  const targetLanguage: Language = from === "en" ? "ny" : "en";
  const canTranslate = input.trim().length > 0 && !busy;
  const directionLabel = from === "en" ? "English → Nyanja" : "Nyanja → English";

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled">
        <Text style={styles.title} accessibilityRole="header">
          Yankhula
        </Text>

        <TouchableOpacity
          onPress={swap}
          style={styles.swap}
          accessibilityRole="button"
          accessibilityLabel={`Current direction ${directionLabel}. Tap to swap.`}>
          <Text style={styles.swapText}>{directionLabel} ⇄</Text>
        </TouchableOpacity>

        <TextInput
          style={styles.input}
          multiline
          value={input}
          onChangeText={setInput}
          maxLength={MAX_TEXT_LENGTH}
          textAlignVertical="top"
          accessibilityLabel="Text to translate"
          placeholder={from === "en" ? "Speak or type English…" : "Lankhulani kapena lembani…"}
          placeholderTextColor="#68706a"
        />
        <Text style={styles.counter}>
          {input.length}/{MAX_TEXT_LENGTH}
        </Text>

        <View style={styles.row}>
          <TouchableOpacity
            style={[styles.button, listening && styles.buttonRecording, busy && styles.buttonDisabled]}
            onPress={startListening}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={listening ? "Listening" : "Start speaking"}
            accessibilityState={{ disabled: busy, selected: listening }}>
            <Text style={styles.buttonText}>{listening ? "Listening…" : "🎤 Speak"}</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.button, !canTranslate && styles.buttonDisabled]}
            onPress={translate}
            disabled={!canTranslate}
            accessibilityRole="button"
            accessibilityLabel="Translate"
            accessibilityState={{ disabled: !canTranslate, busy }}>
            <Text style={styles.buttonText}>Translate</Text>
          </TouchableOpacity>
        </View>

        {busy ? <ActivityIndicator accessibilityLabel="Translating" /> : null}

        {error ? (
          <View style={styles.errorBox} accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <View style={styles.output}>
          <Text style={styles.outputText} accessibilityLiveRegion="polite">
            {output}
          </Text>
          {output ? (
            <TouchableOpacity
              onPress={() => speak(output, targetLanguage)}
              accessibilityRole="button"
              accessibilityLabel="Play translation again">
              <Text style={styles.playAgain}>🔊 Play again</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: "#f6f8f4" },
  container: { padding: 24, paddingTop: 70, paddingBottom: 48 },
  title: { fontSize: 32, fontWeight: "800", color: "#1b5e20" },
  swap: { marginVertical: 16, padding: 12, backgroundColor: "#e8f5e9", borderRadius: 12 },
  swapText: { fontSize: 18, textAlign: "center", fontWeight: "600" },
  input: {
    minHeight: 110,
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 14,
    fontSize: 18,
    color: "#111",
  },
  counter: { alignSelf: "flex-end", marginTop: 4, fontSize: 12, color: "#5b635c" },
  row: { flexDirection: "row", gap: 12, marginVertical: 16 },
  button: { flex: 1, backgroundColor: "#2e7d32", padding: 16, borderRadius: 12 },
  buttonRecording: { backgroundColor: "#c62828" },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { color: "#fff", fontSize: 18, textAlign: "center", fontWeight: "700" },
  errorBox: {
    backgroundColor: "#fdecea",
    borderColor: "#c62828",
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  errorText: { color: "#8e1b16", fontSize: 15 },
  output: { backgroundColor: "#fff", borderRadius: 12, padding: 16, minHeight: 110 },
  outputText: { fontSize: 22, color: "#111" },
  playAgain: { marginTop: 12, color: "#2e7d32", fontSize: 16, fontWeight: "700" },
});
