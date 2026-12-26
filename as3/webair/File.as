package webair
{
	import flash.errors.IOError;
	import flash.events.Event;
	import flash.events.EventDispatcher;
	import flash.events.IOErrorEvent;
	import flash.external.ExternalInterface;
	import flash.net.URLLoader;
	import flash.net.URLLoaderDataFormat;
	import flash.net.URLRequest;
	import flash.utils.ByteArray;

	/** Replaces flash.filesystem.File. Paths refer to the virtual disk maintained by web.js. */
	public class File extends EventDispatcher
	{
		public static const separator:String = '/';

		public static function get userDirectory():File { return new File('/home/user'); }
		public static function get applicationDirectory():File { return new File('/app'); }
		public static function createTempFile():File
		{
			return new File('/tmp/' + new Date().getTime() + Math.floor(Math.random() * 1e6));
		}

		public var data:ByteArray;
		private var path:String;

		public function File(path:String = null)
		{
			var parts:Array = [];
			for each (var part:String in String(path || '').replace(/^file:\/\//, '').replace(/\\/g, '/').split('/'))
			{
				if (part == '..') parts.pop();
				else if (part != '' && part != '.') parts.push(part);
			}
			this.path = '/' + parts.join('/');
		}

		public function get nativePath():String { return path; }
		public function get url():String { return 'file://' + path; }
		public function get name():String { return path.substr(path.lastIndexOf('/') + 1); }
		public function get parent():File { return path == '/' ? null : new File(path.substr(0, path.lastIndexOf('/'))); }
		public function get exists():Boolean { return Air.call('stat', path) != ''; }
		public function get isDirectory():Boolean { return Air.call('stat', path) == 'dir'; }
		public function get isHidden():Boolean { return name.charAt(0) == '.'; }
		public function get isSymbolicLink():Boolean { return false; }

		public function resolvePath(to:String):File
		{
			return new File(/^[\/\\]/.test(to) ? to : path + '/' + to);
		}

		public function getDirectoryListing():Array
		{
			return Air.call('list', path).map(function(name:String, ...rest):File { return resolvePath(name); });
		}

		public function createDirectory():void { Air.call('mkdir', path); }
		public function deleteDirectory(contents:Boolean = false):void { Air.call('remove', path); }
		public function deleteFile():void { Air.call('remove', path); }

		public function copyTo(to:File, overwrite:Boolean = false):void
		{
			if (!exists) throw new IOError('Not found: ' + path);
			if (to.exists && !overwrite) throw new IOError('Already exists: ' + to.nativePath);
			Air.call('copy', path, to.nativePath);
		}

		/** Loads the file into <code>data</code> asynchronously and dispatches Event.COMPLETE. */
		public function load():void
		{
			var loader:URLLoader = new URLLoader;
			loader.dataFormat = URLLoaderDataFormat.BINARY;
			loader.addEventListener(Event.COMPLETE, function(e:Event):void {
				data = loader.data;
				dispatchEvent(new Event(Event.COMPLETE));
			});
			loader.addEventListener(IOErrorEvent.IO_ERROR, function(e:IOErrorEvent):void {
				dispatchEvent(new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, 'Cannot read ' + path));
			});
			loader.load(new URLRequest('http://minibuilder.disk' + encodeURI(path).replace(/[?#]/g, escape)));
		}

		/** Opens the folder chooser of the page and dispatches Event.SELECT when a folder has been chosen. */
		public function browseForDirectory(title:String):void
		{
			ExternalInterface.addCallback('mbBrowsed', function(chosen:String):void {
				path = chosen;
				dispatchEvent(new Event(Event.SELECT));
			});
			Air.call('browse', title, path);
		}
	}
}
