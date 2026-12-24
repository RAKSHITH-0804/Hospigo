export const MESSAGE_PROVIDER = Symbol('MESSAGE_PROVIDER');

export type MessageChannel = 'WHATSAPP' | 'SMS';

/**
 * A hospital's own sender (set up by Indigo). A message sent with it leaves from the hospital's number; a message sent
 * without it (the OTP of a patient or a staff member) leaves from Indigo's number. The credentials are only ever opened
 * for the moment of a send and must never be logged or returned.
 */
export type MessageSenderAccount = { senderNumber: string; credentials: string };

/** A file sent as a message (for example a radiology report), with a short text. */
export type MessageDocument = {
  filename: string;
  contentType: string;
  bytes: Buffer;
  caption: string;
};

export type SendOptions = { sender?: MessageSenderAccount };

export interface MessageProvider {
  send(
    channel: MessageChannel,
    phoneE164: string,
    text: string,
    options?: SendOptions,
  ): Promise<void>;
  /** Optional: a provider that cannot send a file leaves it out, and the caller sends the text only. */
  sendDocument?(
    channel: MessageChannel,
    phoneE164: string,
    document: MessageDocument,
    options?: SendOptions,
  ): Promise<void>;
}
