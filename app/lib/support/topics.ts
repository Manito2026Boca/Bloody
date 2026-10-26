// These reviewed, nonpersonal questions are the entire provider input surface.
export const SUPPORT_HELP_TOPICS = [
  { id: 'general_help', label: 'Qué puede hacer la IA', question: '¿Qué puede hacer la ayuda general de MANITO?' },
  { id: 'human_review', label: 'Revisión de MANITO', question: '¿Cómo solicito revisión del equipo MANITO?' },
  { id: 'privacy', label: 'Cuidar mis datos', question: '¿Qué datos debo evitar compartir en soporte?' },
] as const;

export type SupportTopicId = typeof SUPPORT_HELP_TOPICS[number]['id'];
export function supportHelpTopic(id: unknown) {
  return typeof id === 'string' ? SUPPORT_HELP_TOPICS.find(topic => topic.id === id) : undefined;
}
export function supportHelpTopicForQuestion(question: string) {
  return SUPPORT_HELP_TOPICS.find(topic => topic.question === question);
}
