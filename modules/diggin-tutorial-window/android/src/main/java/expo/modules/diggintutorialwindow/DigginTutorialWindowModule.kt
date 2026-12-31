package expo.modules.diggintutorialwindow

import android.os.Build
import android.view.View
import androidx.core.view.WindowCompat
import com.facebook.react.views.modal.ReactModalHostView
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DigginTutorialWindowModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DigginTutorialWindow")

    AsyncFunction("applyNavigationBar") { modalTag: Int ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return@AsyncFunction
      val modal = appContext.findView<View>(modalTag) as? ReactModalHostView
      val window = modal?.dialog?.takeIf { it.isShowing }?.window ?: return@AsyncFunction
      // RN이 앱 복귀 시 같은 창의 테마를 다시 읽어 시스템 바 속성을 적용한다.
      window.context.theme.applyStyle(R.style.DigginTutorialNavigationBar, true)
      window.isNavigationBarContrastEnforced = false
      WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = false
    }.runOnQueue(Queues.MAIN)
  }
}
