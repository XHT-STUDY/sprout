import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { bridgeMessageSchema, type BridgeMessage, type ParentMessage } from '../protocol.ts';

/**
 * 挂在预览 iframe 上：只接收「当前这个 iframe」发来的运行时消息，过滤掉页面上其它来源。
 */
export function usePreviewBridge(
  onMessage: (message: BridgeMessage) => void,
): { iframeRef: RefObject<HTMLIFrameElement | null>; post: (message: ParentMessage) => void } {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const handlerRef = useRef(onMessage);
  handlerRef.current = onMessage;

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      const frame = iframeRef.current;
      if (!frame?.contentWindow || event.source !== frame.contentWindow) return;
      const parsed = bridgeMessageSchema.safeParse(event.data);
      if (!parsed.success) return;
      handlerRef.current(parsed.data);
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, []);

  const post = useCallback(
    (message: ParentMessage) => iframeRef.current?.contentWindow?.postMessage(message, '*'),
    [],
  );

  return { iframeRef, post };
}
