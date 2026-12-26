package webair
{
	import flash.errors.IOError;
	import flash.utils.ByteArray;

	/**
	 * Replaces flash.filesystem.FileStream for synchronous access.
	 * The complete file is read by open() and written by close().
	 */
	public class FileStream
	{
		private var file:File;
		private var mode:String;
		private var bytes:ByteArray;
		private var text:String;   // pending output while only text has been written, otherwise null

		public function open(file:File, mode:String):void
		{
			this.file = file;
			this.mode = mode;
			bytes = new ByteArray;
			text = '';
			if (mode != FileMode.READ) return;
			if (!file.exists || file.isDirectory) throw new IOError('Cannot open ' + file.nativePath);

			// Binary data is passed to and from web.js as a string with one character per byte.
			var chars:String = Air.call('read', file.nativePath);
			for (var i:int = 0; i < chars.length; i++) bytes.writeByte(chars.charCodeAt(i));
			bytes.position = 0;
		}

		public function get bytesAvailable():uint { return bytes.bytesAvailable; }
		public function readUTFBytes(length:uint):String { return bytes.readUTFBytes(length); }
		public function readBytes(to:ByteArray, offset:uint = 0, length:uint = 0):void { bytes.readBytes(to, offset, length); }

		public function writeUTFBytes(value:String):void
		{
			if (text != null) text += value;
			else bytes.writeUTFBytes(value);
		}

		public function writeByte(value:int):void
		{
			toBytes();
			bytes.writeByte(value);
		}

		public function writeBytes(from:ByteArray, offset:uint = 0, length:uint = 0):void
		{
			toBytes();
			bytes.writeBytes(from, offset, length);
		}

		private function toBytes():void
		{
			if (text) bytes.writeUTFBytes(text);
			text = null;
		}

		public function close():void
		{
			if (mode == FileMode.READ) return;
			if (text != null)
			{
				Air.call('writeText', file.nativePath, text);
				return;
			}
			var parts:Array = [];
			for (var i:int = 0; i < bytes.length; i += 4096)
			{
				var part:String = '';
				for (var j:int = i; j < i + 4096 && j < bytes.length; j++) part += String.fromCharCode(bytes[j]);
				parts.push(part);
			}
			Air.call('writeBytes', file.nativePath, parts.join(''));
		}
	}
}
