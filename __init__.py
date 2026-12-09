"""
ComfyUI Mobile Download Bridge
Frontend-only ComfyUI extension that relays app requests to RunpodDirect.
"""
import logging

WEB_DIRECTORY = "./web"
NODE_CLASS_MAPPINGS = {}
NODE_DISPLAY_NAME_MAPPINGS = {}

logging.info("[ComfyUI Mobile Bridge] backend package loaded; frontend extension directory registered")

__all__ = ["WEB_DIRECTORY", "NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS"]
