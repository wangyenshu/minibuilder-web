package webair
{
	import flash.events.Event;
	import flash.events.IEventDispatcher;
	import flash.system.System;

	/**
	 * Replaces flash.desktop.Clipboard.
	 *
	 * Browsers expose the clipboard text only during a DOM "paste" event. web.js forwards the text from that event
	 * to paste(), and generalClipboard provides it while the listeners of Event.PASTE run. At other times it is empty.
	 */
	public class Clipboard
	{
		public static const generalClipboard:Clipboard = new Clipboard;

		/** Dispatches Event.PASTE to the target with the given text on the clipboard. */
		public static function paste(text:String, target:IEventDispatcher):void
		{
			generalClipboard.content = text;
			target.dispatchEvent(new Event(Event.PASTE));
			generalClipboard.content = null;
		}

		private var content:Object;

		public function Clipboard(files:Array = null) { content = files; }

		public function hasFormat(format:String):Boolean
		{
			return format == ClipboardFormats.TEXT_FORMAT ? content is String : content is Array;
		}

		public function getData(format:String):Object { return hasFormat(format) ? content : null; }

		public function setData(format:String, data:Object):Boolean
		{
			System.setClipboard(String(data));
			return true;
		}
	}
}
