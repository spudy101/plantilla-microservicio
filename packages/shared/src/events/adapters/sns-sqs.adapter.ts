// packages/shared/src/events/adapters/sns-sqs.adapter.ts
//
// Bus para AWS (fan-out clásico):
//   - Publicar: un único SNS topic con el atributo `type` en cada mensaje.
//   - Consumir: cada servicio tiene SU cola SQS suscrita al topic (con filter
//     policy por `type` si quiere recibir solo lo que le importa).
//   - Reintentos: si el handler falla no se borra el mensaje; vuelve tras el
//     visibility timeout. La DLQ se configura con la redrive policy de la cola.
//
// Variables: EVENTS_SNS_TOPIC_ARN, EVENTS_SQS_QUEUE_URL, AWS_REGION, AWS_ENDPOINT (LocalStack).

import { SNSClient, PublishCommand } from '@aws-sdk/client-sns';
import { SQSClient, ReceiveMessageCommand, DeleteMessageCommand, type Message } from '@aws-sdk/client-sqs';
import { errorMessage } from '../../utils/error-message.util';
import { logger } from '../../utils/logger.util';
import type { EventAdapter, OnMessage } from '../event-adapter';
import type { EventEnvelope } from '../event-envelope';

const WAIT_TIME_SECONDS = 20; // long polling
const MAX_MESSAGES = 10;
const ERROR_BACKOFF_MS = 5000;

/** Sin "raw message delivery", SNS envuelve el sobre en { Type: 'Notification', Message }. */
interface SnsNotification {
  Type?: string;
  Message?: string;
}

const sleep = (ms: number): Promise<void> =>
  new Promise(resolve => {
    setTimeout(resolve, ms);
  });

class SnsSqsAdapter implements EventAdapter {
  readonly #sns: SNSClient;
  readonly #sqs: SQSClient;
  readonly #topicArn: string;
  readonly #queueUrl: string | undefined;
  #running = false;
  #onMessage: OnMessage | null = null;

  constructor({ region, topicArn, queueUrl, endpoint }: SnsSqsAdapter.Options) {
    if (!topicArn) {
      throw new Error('EVENTS_SNS_TOPIC_ARN es obligatorio con EVENT_BUS_DRIVER=sns-sqs');
    }
    const clientConfig = { region, ...(endpoint && { endpoint }) };
    this.#sns = new SNSClient(clientConfig);
    this.#sqs = new SQSClient(clientConfig);
    this.#topicArn = topicArn;
    this.#queueUrl = queueUrl;
  }

  async publish(envelope: EventEnvelope): Promise<void> {
    await this.#sns.send(
      new PublishCommand({
        TopicArn: this.#topicArn,
        Message: JSON.stringify(envelope),
        MessageAttributes: {
          type: { DataType: 'String', StringValue: envelope.type },
          source: { DataType: 'String', StringValue: envelope.source }
        }
      })
    );
  }

  // eslint-disable-next-line require-await
  async start(onMessage: OnMessage): Promise<void> {
    if (!this.#queueUrl) {
      throw new Error('EVENTS_SQS_QUEUE_URL es obligatorio para consumir eventos con sns-sqs');
    }
    this.#onMessage = onMessage;
    this.#running = true;
    void this.#loop();
    logger.info('Consumiendo eventos desde SQS', { queueUrl: this.#queueUrl });
  }

  // eslint-disable-next-line require-await
  async stop(): Promise<void> {
    this.#running = false;
  }

  async #loop(): Promise<void> {
    while (this.#running) {
      try {
        const { Messages = [] } = await this.#sqs.send(
          new ReceiveMessageCommand({
            QueueUrl: this.#queueUrl,
            MaxNumberOfMessages: MAX_MESSAGES,
            WaitTimeSeconds: WAIT_TIME_SECONDS
          })
        );
        for (const message of Messages) {
          await this.#handle(message);
        }
      } catch (error: unknown) {
        logger.error('Error leyendo la cola SQS', { error: errorMessage(error) });
        await sleep(ERROR_BACKOFF_MS);
      }
    }
  }

  async #handle(message: Message): Promise<void> {
    try {
      const body = JSON.parse(String(message.Body)) as SnsNotification & EventEnvelope;
      const envelope = body.Type === 'Notification' ? (JSON.parse(String(body.Message)) as EventEnvelope) : body;
      await this.#onMessage?.(envelope);
      await this.#sqs.send(new DeleteMessageCommand({ QueueUrl: this.#queueUrl, ReceiptHandle: message.ReceiptHandle }));
    } catch (error: unknown) {
      // No se borra: SQS lo reentrega tras el visibility timeout (y a la DLQ tras maxReceiveCount).
      logger.error('Falló el procesamiento de un mensaje SQS', { messageId: message.MessageId, error: errorMessage(error) });
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-namespace
namespace SnsSqsAdapter {
  export interface Options {
    region: string;
    topicArn: string | undefined;
    queueUrl?: string | undefined;
    endpoint?: string | undefined;
  }
}

export = SnsSqsAdapter;
