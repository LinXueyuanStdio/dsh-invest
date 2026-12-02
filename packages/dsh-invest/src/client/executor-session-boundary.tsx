/**
 * 执行会话 surface 的本地错误边界。
 *
 * 宿主的面板边界只显示 “This panel failed to render”，不保留组件栈；这里先接住，
 * 把 error + componentStack 打到 console 并给出可读错误态，避免整块投资面板白屏。
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportToHost } from './diagnostics.ts';

interface Props { readonly children?: ReactNode }
interface State { readonly error: Error | null }

export class ExecutorSessionBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State { return { error }; }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[dsh-invest] executor session render failed:', error, info.componentStack);
    // 生产构建只给得出 React 的数字错误码；组件栈是定位到具体区块的唯一线索。
    reportToHost('ui.executor-session.render-error', {
      message: error.message,
      componentStack: info.componentStack ?? '',
    });
  }

  private readonly retry = (): void => { this.setState({ error: null }); };

  override render(): ReactNode {
    if (this.state.error === null) return this.props.children ?? null;
    return (
      <div className="dsh-invest-executor-session-page-error" data-session-render-error>
        <p>执行会话渲染失败：{this.state.error.message}</p>
        <button type="button" onClick={this.retry}>重试</button>
      </div>
    );
  }
}
