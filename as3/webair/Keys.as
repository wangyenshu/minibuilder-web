package webair
{
	import flash.display.DisplayObjectContainer;
	import flash.display.InteractiveObject;
	import flash.display.Stage;
	import flash.events.Event;
	import flash.events.FocusEvent;
	import flash.events.KeyboardEvent;
	import flash.events.TextEvent;
	import flash.external.ExternalInterface;
	import flash.text.TextField;
	import flash.utils.setTimeout;

	/** Keyboard and focus handling required in Ruffle 0.8.0. See docs/porting-notes.md. */
	public class Keys
	{
		// Clipboard commands by key code. Paste is triggered by the DOM "paste" event, see Clipboard.
		private static const COMMANDS:Object = {65: Event.SELECT_ALL, 67: Event.COPY, 88: Event.CUT};

		private static var stage:Stage;
		private static var focused:Array = [];   // objects in order of focus, most recent last

		/** Installs the listeners. Called once per player. */
		public static function init(stage:Stage):void
		{
			Keys.stage = stage;
			var ctrl:Boolean;

			// Ruffle dispatches no clipboard events to objects other than text fields.
			stage.addEventListener(KeyboardEvent.KEY_DOWN, function(e:KeyboardEvent):void {
				ctrl = e.ctrlKey && !e.altKey;
				if (ctrl && COMMANDS[e.keyCode] && stage.focus && !(stage.focus is TextField))
					stage.focus.dispatchEvent(new Event(COMMANDS[e.keyCode]));
			}, true, 1000);

			// Ruffle sends text input for Ctrl+letter as well. Without this listener, the letter of a shortcut
			// that opens a dialog is inserted into the dialog's text field.
			stage.addEventListener(TextEvent.TEXT_INPUT, function(e:TextEvent):void {
				if (ctrl) e.preventDefault();
			}, true, 1000);

			stage.addEventListener(FocusEvent.FOCUS_IN, function(e:FocusEvent):void {
				focused = focused.filter(function(o:Object, ...rest):Boolean { return o != e.target; });
				focused.push(e.target);
			}, true);

			// Called by web.js when the player receives the DOM focus. Ruffle clears stage.focus when it loses it.
			ExternalInterface.addCallback('mbFocus', restoreFocus);

			// Ruffle clears stage.focus when the focused object itself is removed, but not when one of its parents is.
			// After a dialog has been closed, key events would still be sent to an object of that dialog.
			stage.addEventListener(Event.REMOVED, function(e:Event):void {
				var parent:DisplayObjectContainer = e.target as DisplayObjectContainer;
				if (stage.focus && (stage.focus == e.target || parent && parent.contains(stage.focus))) setTimeout(restoreFocus, 1);
			});
		}

		/** Returns the focus to the most recently focused object that is still on the stage. */
		private static function restoreFocus():void
		{
			while (focused.length && !focused[focused.length - 1].stage) focused.pop();
			if (!(stage.focus && stage.focus.stage) && focused.length) stage.focus = InteractiveObject(focused[focused.length - 1]);
		}
	}
}
