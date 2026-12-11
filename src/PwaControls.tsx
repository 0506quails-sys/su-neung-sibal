import { useId } from 'react'
import type { ReactNode } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { useAppUpdates, useInstall } from './pwa.ts'

const offlineLabels = {
  preparing: '오프라인 준비 중',
  ready: '오프라인 사용 가능',
  unavailable: '오프라인 저장을 완료하지 못했어요',
  unsupported: '오프라인은 HTTPS 또는 localhost의 프로덕션 빌드에서 준비돼요',
}

export function PwaControls({ save, navigation }: { save: () => boolean; navigation?: ReactNode }) {
  const helpId = useId()
  const { installed, showHelp, install } = useInstall()
  const { offlineStatus, updateAvailable, updateBusy, updateError, applyUpdate } = useAppUpdates(save)

  return (
    <div className="app-actions">
      <div className="app-actions-row">
        <p className="offline-status" data-offline={offlineStatus} role="status">
          <span aria-hidden="true" />{offlineLabels[offlineStatus]}
        </p>
        <div className="app-actions-buttons">
          {navigation}
          {updateAvailable && (
            <button className="button secondary" type="button" onClick={applyUpdate} disabled={updateBusy}>
              <RefreshCw size={16} aria-hidden="true" />
              {updateBusy ? '업데이트 적용 중' : '업데이트 적용'}
            </button>
          )}
          {!installed && (
            <button
              className="button primary"
              type="button"
              onClick={() => void install()}
              aria-expanded={showHelp}
              aria-controls={showHelp ? helpId : undefined}
            >
              <Download size={16} aria-hidden="true" />앱 설치
            </button>
          )}
        </div>
      </div>
      {updateAvailable && <p className="app-actions-note" role="status">업데이트 가능 · 적용하면 진행 상태를 저장한 뒤 다시 열어요.</p>}
      {updateError && <p className="app-actions-note app-actions-error" role="alert">{updateError}</p>}
      {showHelp && !installed && (
        <p className="app-actions-note" id={helpId}>
          Android Chrome의 ⋮ 메뉴에서 <strong>앱 설치</strong> 또는 <strong>홈 화면에 추가 → 설치</strong>를 선택하세요.
        </p>
      )}
    </div>
  )
}
