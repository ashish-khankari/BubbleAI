import {useCallback,useEffect,useRef,useState} from "react";
import {Animated,Keyboard,ScrollView,TextInput,View,type KeyboardEvent} from "react-native";

export function useFormKeyboard(reduced:boolean){
  const viewport=useRef<View>(null);
  const scroll=useRef<ScrollView>(null);
  const bounds=useRef<View>(null);
  const [open,setOpen]=useState(false);
  const [overlap,setOverlap]=useState(0);
  const offset=useRef(0);
  const keyboardTop=useRef(Infinity);
  const lift=useRef(new Animated.Value(0)).current;
  const reveal=useCallback(()=>{
    const input=TextInput.State.currentlyFocusedInput();
    const area=scroll.current;
    if(!area || !input) return;
    bounds.current?.measureInWindow((_x,y,_width,height)=>{
      input.measureInWindow((_left,top,_w,h)=>{
        const bottom=Math.min(y+height,keyboardTop.current)-18;
        const delta=top<y+10 ? top-y-10 : Math.max(0,top+h-bottom);
        if(delta) area.scrollTo({y:Math.max(0,offset.current+delta),animated:!reduced});
      });
    });
  },[reduced]);
  const resize=useCallback(()=>{
    viewport.current?.measureInWindow((_x,y,_width,height)=>{
      // Only compensate for the part Android's adjustResize hasn't already handled.
      setOverlap(Math.max(0,Math.round(y+height-keyboardTop.current)));
    });
  },[]);
  useEffect(()=>{
    const show=Keyboard.addListener("keyboardDidShow",(event:KeyboardEvent)=>{
      keyboardTop.current=event.endCoordinates.screenY;
      setOpen(true);resize();
    });
    const hide=Keyboard.addListener("keyboardDidHide",()=>{
      keyboardTop.current=Infinity;
      setOverlap(0);setOpen(false);
    });
    return ()=>{show.remove();hide.remove();};
  },[resize]);
  useEffect(()=>{
    Animated.timing(lift,{toValue:open?1:0,duration:reduced?0:200,useNativeDriver:false}).start();
    const id=setTimeout(()=>{if(open) reveal();},reduced?10:235);
    return ()=>clearTimeout(id);
  },[open,reveal,lift,reduced,overlap]);
  return {viewport,bounds,scroll,open,overlap,offset,resize,reveal,
    focus:()=>{if(Keyboard.isVisible()) setOpen(true);requestAnimationFrame(reveal);},
    header:{overflow:"hidden" as const,maxHeight:lift.interpolate({inputRange:[0,1],outputRange:[250,0]}),
      opacity:lift.interpolate({inputRange:[0,1],outputRange:[1,0]})}};
}
