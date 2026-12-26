package webair
{
	import flash.events.EventDispatcher;

	/** Replaces flash.desktop.NativeApplication. */
	public class NativeApplication extends EventDispatcher
	{
		public static const nativeApplication:NativeApplication = new NativeApplication;

		public var menu:NativeMenu;

		public function setAsDefaultApplication(extension:String):void { }

		/**
		 * Players cannot access each other, so the list contains a single placeholder for the startup window.
		 * MiniBuilder uses the list only to show that window.
		 */
		public function get openedWindows():Array
		{
			var startup:Object = {windowID: 'main', showStartupScreen: function():void { Air.call('startup'); }};
			return [new NativeWindow({getChildAt: function(i:int):Object { return startup; }})];
		}
	}
}
