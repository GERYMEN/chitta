package com.tracker

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/** R5: lets JS mirror the effective auto-read state into the receiver flag. */
class SmsAutoReadModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "SmsAutoRead"

  @ReactMethod
  fun setEnabled(enabled: Boolean, promise: Promise) {
    SmsAutoReadPrefs.setEnabled(reactApplicationContext, enabled)
    // RCS business messages never fire SMS_RECEIVED: arm / disarm the MMS-store watcher too.
    if (enabled) {
      RcsAutoReadJobService.ensureScheduled(reactApplicationContext)
    } else {
      RcsAutoReadJobService.cancel(reactApplicationContext)
    }
    promise.resolve(enabled)
  }
}
