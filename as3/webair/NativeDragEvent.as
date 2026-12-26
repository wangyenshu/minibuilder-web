package webair
{
	import flash.events.Event;

	/** Replaces flash.events.NativeDragEvent. */
	public class NativeDragEvent extends Event
	{
		public static const NATIVE_DRAG_ENTER:String = 'nativeDragEnter';
		public static const NATIVE_DRAG_DROP:String = 'nativeDragDrop';
		public var clipboard:Clipboard;

		public function NativeDragEvent(type:String, clipboard:Clipboard)
		{
			super(type);
			this.clipboard = clipboard;
		}
	}
}
