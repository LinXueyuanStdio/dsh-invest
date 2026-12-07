/**
 * 新建分组弹窗。
 *
 * 与新建动态分组一样走宿主 `Modal`:遮罩、Esc、焦点层与焦点归还都由宿主负责,
 * 这里只提供名称输入与两个动作。tab 栏里不再就地展开输入行。
 *
 * @module dsh-invest-watchlist/client/components/group-dialog
 */

import { useState, type ReactElement } from 'react';
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives';
import type { Translate } from '../i18n.ts';

export interface GroupDialogProps {
  readonly t: Translate;
  readonly onClose: () => void;
  /** 名称已去掉首尾空白,且保证非空。 */
  readonly onCreate: (name: string) => void;
}

/** 新建分组。 */
export function GroupDialog(props: GroupDialogProps): ReactElement {
  const { t } = props;
  const [name, setName] = useState('');
  const trimmed = name.trim();

  const submit = (): void => {
    if (trimmed === '') return;
    props.onCreate(trimmed);
  };

  return (
    <Modal
      open
      title={t('group.new')}
      closeLabel={t('surface.close')}
      onClose={props.onClose}
      className="dsh-invest-watchlist-group-dialog"
      footer={(
        <>
          <button type="button" className="dsh-invest-watchlist-button" onClick={props.onClose}>
            {t('group.cancel')}
          </button>
          <button
            type="button"
            className="dsh-invest-watchlist-button is-primary"
            data-testid="group-dialog-create"
            disabled={trimmed === ''}
            onClick={submit}
          >
            {t('group.create')}
          </button>
        </>
      )}
    >
      <label className="dsh-invest-watchlist-group-dialog-field">
        <span>{t('group.namePlaceholder')}</span>
        <input
          data-modal-autofocus
          data-testid="group-dialog-input"
          value={name}
          placeholder={t('group.namePlaceholder')}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            submit();
          }}
        />
      </label>
    </Modal>
  );
}
