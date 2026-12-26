package it.ristorante.simulatoresale;

import android.content.Context;
import android.content.res.ColorStateList;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

/** What the app says in place of a page that keeps dying: no WebView, which may be what fails. */
final class DeadPage {
  private DeadPage() {}

  static View create(Context context, Runnable retry) {
    float dp = context.getResources().getDisplayMetrics().density;
    int gap = Math.round(24 * dp);
    LinearLayout box = new LinearLayout(context);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setGravity(Gravity.CENTER);
    box.setPadding(gap, gap, gap, gap);
    box.setBackgroundColor(context.getColor(R.color.ground));

    TextView text = new TextView(context);
    text.setText(R.string.page_keeps_closing);
    text.setTextSize(TypedValue.COMPLEX_UNIT_DIP, 18);
    text.setTextColor(context.getColor(R.color.ink));
    text.setGravity(Gravity.CENTER);
    box.addView(text);

    Button button = new Button(context);
    button.setText(R.string.retry);
    button.setAllCaps(false);
    button.setTextColor(context.getColor(android.R.color.white));
    button.setBackgroundTintList(ColorStateList.valueOf(context.getColor(R.color.wine)));
    button.setMinHeight(Math.round(48 * dp));
    button.setOnClickListener(v -> retry.run());
    LinearLayout.LayoutParams below = new LinearLayout.LayoutParams(
        LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
    below.topMargin = gap;
    box.addView(button, below);
    return box;
  }
}
