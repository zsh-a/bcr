import type { VoiceSettings } from './content';

/** Drama model IDs are independent of their runtime and quantization revision. */
export const isDramaVoice = (voice: VoiceSettings) => /^drama-3(?:-|$)/i.test(voice.model);

/** Directions may change delivery, never the narration's words or punctuation. */
export function dramaDirectedText(voice: VoiceSettings, id: string, text: string) {
  const directed = voice.generation?.paragraphs?.[id]?.text ?? text;
  const spoken = directed.replace(
    /\[[^[\]\n]*\]|<\/?(?:emphasis|slow|whisper|soft|faster|slower|stress|forceful)>/g,
    '',
  );
  if (spoken.trim() !== text.trim()) {
    throw new Error(`Drama 3 段落提示改变了口播文字: ${id}`);
  }
  if (/\[|\]|<|>/.test(spoken)) {
    throw new Error(`Drama 3 段落含不支持的标记: ${id}`);
  }
  const style = voice.generation?.styleTag?.trim();
  if (style && !/^(?:\[[^[\]\n]+\]\s*)+$/.test(style)) {
    throw new Error(`Drama 3 styleTag 只能包含方括号指导: ${id}`);
  }
  return style && !directed.trimStart().startsWith('[') ? `${style} ${directed}` : directed;
}

/** Translate the legacy runtime's frame budget without silently overriding conflicts. */
export function dramaNativeOptions(options: NonNullable<VoiceSettings['generation']>['options']) {
  const mapped = { ...options };
  if (mapped.max_new !== undefined) {
    if (mapped.max_tokens !== undefined && mapped.max_tokens !== mapped.max_new) {
      throw new Error('Drama 3 max_new 与 max_tokens 冲突');
    }
    mapped.max_tokens = mapped.max_new;
    delete mapped.max_new;
  }
  return mapped;
}
