package webair
{
	import flash.display.DisplayObject;
	import flash.display.Stage;
	import flash.events.Event;
	import flash.events.EventDispatcher;
	import flash.external.ExternalInterface;
	import flash.text.TextField;

	/**
	 * Replaces flash.display.NativeWindow. Each AIR window is a tab of the page with its own Ruffle player,
	 * so there is exactly one instance per player.
	 */
	public class NativeWindow extends EventDispatcher
	{
		public static const CLOSING:String = 'closing';

		private static var own:NativeWindow;

		/** Replaces the property stage.nativeWindow, which cannot be added to Stage. */
		public static function of(stage:Stage):NativeWindow
		{
			if (!own) own = new NativeWindow(stage);
			return own;
		}

		public var stage:*;
		public var visible:Boolean = true;
		private var _menu:NativeMenu;

		public function NativeWindow(stage:*)
		{
			this.stage = stage;
			if (!(stage is Stage)) return;   // placeholder created by NativeApplication.openedWindows
			Keys.init(stage);

			// Returns true if the window may be closed, false if a listener has cancelled the event.
			ExternalInterface.addCallback('mbClosing', function():Boolean {
				return dispatchEvent(new Event(CLOSING, false, true));
			});
			ExternalInterface.addCallback('mbMenu', function(path:String):void {
				_menu.select(path);
			});
			ExternalInterface.addCallback('mbPaste', function(text:String):void {
				if (stage.focus && !(stage.focus is TextField)) Clipboard.paste(text, stage.focus);
			});
			ExternalInterface.addCallback('mbDrop', function(paths:Array):void {
				var files:Array = paths.map(function(path:String, ...rest):File { return new File(path); });
				for (var i:int = stage.numChildren - 1; i >= 0; i--)
					DisplayObject(stage.getChildAt(i)).dispatchEvent(
						new NativeDragEvent(NativeDragEvent.NATIVE_DRAG_DROP, new Clipboard(files)));
			});
		}

		public function set title(value:String):void { Air.call('title', value); }

		public function get menu():NativeMenu { return _menu; }
		public function set menu(value:NativeMenu):void
		{
			_menu = value;
			Air.call('menu', value.describe());
		}

		public function close():void { Air.call('close'); }
		public function activate():void { }
		public function notifyUser(type:String):void { }
	}
}
